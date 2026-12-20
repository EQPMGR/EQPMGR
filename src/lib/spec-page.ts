// Server-only: read a bike's spec page from a link a rider pasted, and return
// its text for the importer (/api/bike-import).
//
// The link comes from outside, so this must never reach anything private
// (SSRF): only http(s) on the normal ports, no bare IP addresses, and every
// address a name resolves to is checked at the moment of connecting, on each
// redirect too. Size, time and redirects are capped.
import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import type { Readable } from 'node:stream';

const MAX_BYTES = 6 * 1024 * 1024; // unpacked; the biggest brand page seen is 1.3 MB
const MAX_MS = 12_000; // whole read, redirects included
const MAX_REDIRECTS = 4;

/** bad_link: not a usable web address. unreadable: the page gave us no parts list. */
export class SpecPageError extends Error {
  constructor(public code: 'bad_link' | 'unreadable', public reason: string) { super(reason); }
}

// ---- Addresses ----

const PRIVATE_V4 = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as [string, number][]) PRIVATE_V4.addSubnet(net, bits, 'ipv4');

// Public IPv6 is 2000::/3, minus ranges that are reserved or wrap an IPv4 address.
const PUBLIC_V6 = new BlockList();
PUBLIC_V6.addSubnet('2000::', 3, 'ipv6');
const RESERVED_V6 = new BlockList();
RESERVED_V6.addSubnet('2001::', 23, 'ipv6');
RESERVED_V6.addSubnet('2001:db8::', 32, 'ipv6');
RESERVED_V6.addSubnet('2002::', 16, 'ipv6');

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !PRIVATE_V4.check(address, 'ipv4');
  if (family === 6) return PUBLIC_V6.check(address, 'ipv6') && !RESERVED_V6.check(address, 'ipv6');
  return false;
}

/** The connection uses exactly the addresses checked here, so a name can't change in between. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, found) => {
    if (err) return callback(err, '', 0);
    const addresses = found as unknown as { address: string; family: number }[];
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) {
      return callback(new SpecPageError('bad_link', 'not a public address'), '', 0);
    }
    if (options.all) return (callback as unknown as (e: null, a: typeof addresses) => void)(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

/** A pasted link ("norco.com/bikes/..." is fine) as a safe public web address. */
export function parseSpecLink(input: string): URL {
  const raw = input.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new SpecPageError('bad_link', 'not a web address');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (raw.length > 2000 || !/^https?:$/.test(url.protocol) || url.port || url.username || url.password
    || isIP(host) || !host.includes('.') || /\.(local|localhost|internal|lan|home|arpa)\.?$/i.test(host)) {
    throw new SpecPageError('bad_link', 'not a public web address');
  }
  url.hash = '';
  return url;
}

// ---- Fetching ----

function getOnce(url: URL, signal: AbortSignal): Promise<{ redirect: string } | { html: string }> {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).get(url, {
      lookup: publicLookup,
      signal,
      agent: false,
      // Say which protocol we speak, as browsers and fetch do: Shopify shops answer 429 without it.
      ...(url.protocol === 'https:' ? { ALPNProtocols: ['http/1.1'] } : {}),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; BikeSpecReader/1.0)',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-CA,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br',
      },
    }, (response) => {
      const fail = (reason: string) => { response.destroy(); reject(new SpecPageError('unreadable', reason)); };
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.destroy();
        return resolve({ redirect: response.headers.location });
      }
      if (status !== 200) return fail(`status ${status}`);
      if (!/html/i.test(response.headers['content-type'] ?? '')) return fail('not a web page');

      const encoding = (response.headers['content-encoding'] ?? '').toLowerCase();
      const unpack = encoding === 'gzip' ? createGunzip() : encoding === 'br' ? createBrotliDecompress() : encoding === 'deflate' ? createInflate() : null;
      const body: Readable = unpack ? response.pipe(unpack) : response;
      const chunks: Buffer[] = [];
      let size = 0;
      body.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) { unpack?.destroy(); return fail('page too big'); }
        chunks.push(chunk);
      });
      body.on('end', () => resolve({ html: Buffer.concat(chunks).toString('utf8') }));
      body.on('error', reject);
      response.on('error', reject);
    });
    request.on('error', reject);
  });
}

async function fetchPage(start: URL): Promise<string> {
  const signal = AbortSignal.timeout(MAX_MS);
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const result = await getOnce(url, signal);
    if ('html' in result) return result.html;
    url = parseSpecLink(new URL(result.redirect, url).toString());
  }
  throw new SpecPageError('unreadable', 'too many redirects');
}

// ---- HTML to text ----
// Plain scanning, no backtracking regexes: a hostile page must not be able to
// tie up the server.

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', deg: '°', reg: '®', trade: '™', times: '×', eacute: 'é', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', frac12: '½', hellip: '…' };
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z0-9]{2,8});/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  });
}

const SKIP = new Set(['script', 'style', 'noscript', 'svg', 'template', 'nav', 'footer', 'select', 'iframe']);
const INLINE = new Set(['a', 'b', 'i', 'em', 'strong', 'span', 'sup', 'sub', 'small', 'font', 'mark', 'u', 'abbr']);

/** Where a tag ends. A ">" inside a quoted attribute doesn't count. Stops at the next "<", so it stays fast. */
function tagEnd(html: string, open: number): number {
  let quote = '';
  for (let i = open + 1; i < html.length; i++) {
    const c = html[i];
    if (c === '<') break;
    if (quote) { if (c === quote) quote = ''; }
    else if ((c === '"' || c === "'") && html[i - 1] === '=') quote = c;
    else if (c === '>') return i;
  }
  return html.indexOf('>', open);
}

/** Visible text, one line per block. */
export function htmlToText(html: string): string {
  const lower = html.toLowerCase();
  const out: string[] = [];
  const neverCloses = new Set<string>();
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf('<', at);
    if (open < 0) { out.push(html.slice(at)); break; }
    out.push(html.slice(at, open));
    if (html.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open + 4);
      if (end < 0) break;
      at = end + 3;
      continue;
    }
    const close = tagEnd(html, open);
    if (close < 0) break;
    const tag = /^<\/?([a-z][a-z0-9-]{0,30})/.exec(lower.slice(open, open + 34))?.[1] ?? '';
    at = close + 1;
    if (SKIP.has(tag) && lower[open + 1] !== '/' && html[close - 1] !== '/' && !neverCloses.has(tag)) {
      const end = lower.indexOf(`</${tag}`, at);
      if (end < 0) neverCloses.add(tag);
      else { const endClose = html.indexOf('>', end); at = endClose < 0 ? html.length : endClose + 1; }
    }
    out.push(INLINE.has(tag) ? ' ' : '\n');
  }
  return decodeEntities(out.join('')).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

// Some makers (Norco, Rocky Mountain, Santa Cruz) keep the spec list as data inside the
// page: {"field":"Cassette","value":"Shimano ..."} or {"Cassette":"Shimano ..."}.
const PART_LABEL = /^(frame|fork|(rear )?shock|cassette|chain|chainrings?|cranks?|crankset|cranks & chainring|(front|rear) derailleur|(front |rear )?shifters?|(front |rear )?brakes?|(front |rear )?brake (levers?|rotors?)|(front |rear )?rotors?|(front |rear )?(rims?|hubs?|tires?|wheels?)|wheelset|spokes|saddle|seatpost|seat ?post|seat ?post clamp|seat clamp|stem|handlebars?|grips?|grips\/bar tape|valves|chain ?guide|bar tape|headset|bottom bracket|pedals|motor|battery|display|charger)$/i;

function unescapeJson(text: string): string {
  try { return String(JSON.parse(`"${text}"`)); } catch { return text; }
}

/** Labels written as data keys ("rear_shock", "bb") in plain words. */
function partLabel(label: string): string {
  const l = label.replace(/_/g, ' ').trim();
  const known: Record<string, string> = { bb: 'Bottom Bracket', 'right shifter': 'Rear Shifter', 'left shifter': 'Front Shifter', 'grips bar tape': 'Grips/Bar Tape' };
  return known[l.toLowerCase()] ?? l;
}

/**
 * The part lines of the bike the page is about. A page can hold the data of
 * several bikes or builds one after the other, and mixing them would give a bike
 * that doesn't exist. So a repeated label starts a new bike, and the one whose
 * own title matches the page title wins, else the first.
 */
export function hiddenSpecLines(html: string, pageTitle = ''): string[] {
  // Santa Cruz: the data is URL-encoded.
  const data = html.includes('%22value%22')
    ? html.replace(/(?:%[0-9a-f]{2})+/gi, (run) => { try { return decodeURIComponent(run); } catch { return run; } })
    : html;
  const title = pageTitle.toLowerCase();

  for (const pattern of [
    /"field":"([^"\\]{2,40})","value":"((?:[^"\\]|\\.){2,400})"/g, // Norco
    /"([^"\\]{2,40})":\{"value":"((?:[^"\\]|\\.){2,400})"/g, // Santa Cruz
    /"([^"\\]{2,40})":"((?:[^"\\]|\\.){2,400})"/g, // Rocky Mountain
  ]) {
    const bikes: { start: number; lines: Map<string, string> }[] = [];
    for (const m of data.matchAll(pattern)) {
      const label = partLabel(unescapeJson(m[1]));
      if (!PART_LABEL.test(label)) continue;
      const value = decodeEntities(unescapeJson(m[2])).replace(/<[^<>]{0,200}>/g, ' ').replace(/\s+/g, ' ').trim();
      if (value.length < 2) continue;
      if (!bikes.length || bikes[bikes.length - 1].lines.has(label.toLowerCase())) bikes.push({ start: m.index, lines: new Map() });
      bikes[bikes.length - 1].lines.set(label.toLowerCase(), `${label}: ${value}`);
    }
    const text = (b: (typeof bikes)[number]) => [...b.lines.values()];
    const whole = bikes.map((b, i) => ({ ...b, end: bikes[i + 1]?.start ?? data.length }))
      .filter((b) => countPartWords(text(b).join('\n')) >= MIN_PART_WORDS).slice(0, 50);
    if (!whole.length) continue;
    const ownTitle = (b: (typeof whole)[number]) => {
      const name = /"title":\s*"([^"\\]{4,120})"/.exec(data.slice(b.start, Math.min(b.end, b.start + 20_000)))?.[1].toLowerCase() ?? '';
      return name && title.includes(name) ? name.length : 0;
    };
    return text(whole.reduce((best, b) => (ownTitle(b) > ownTitle(best) ? b : best)));
  }
  return [];
}

// ---- Finding the parts list ----

const PART_WORDS = ['fork', 'cassette', 'chain', 'crank', 'derailleur', 'shift', 'brake', 'rim', 'hub', 'tire', 'saddle', 'seatpost', 'stem', 'handlebar', 'headset', 'bottom bracket'];
/** Fewer different part words than this close together is not a parts list. */
const MIN_PART_WORDS = 8;

function countPartWords(text: string): number {
  const lower = text.toLowerCase().replace(/seat post/g, 'seatpost').replace(/tyre/g, 'tire');
  return PART_WORDS.filter((w) => lower.includes(w)).length;
}

/**
 * Is this a real parts list, or only its headings with the values filled in later
 * by scripts? Real lists have sizes and part codes on or right below the part's line.
 */
function hasPartsList(text: string): boolean {
  if (countPartWords(text) < MIN_PART_WORDS) return false;
  const lines = text.split('\n');
  const withNumbers = lines.filter((line, i) => /\d/.test(line) || (line.length < 40 && /\d/.test(lines[i + 1] ?? '')));
  return countPartWords(withNumbers.join('\n')) >= 5;
}

/** The stretch of lines, up to `size` characters, that mentions the most parts. */
function densestStretch(text: string, size: number): string {
  if (text.length <= size) return text;
  const lines = text.split('\n').flatMap((l) => l.match(/[\s\S]{1,1000}/g) ?? []);
  const scores = lines.map(countPartWords);
  let start = 0, length = 0, score = 0, best = -1, bestStart = 0, bestEnd = 0;
  for (let end = 0; end < lines.length; end++) {
    length += lines[end].length + 1;
    score += scores[end];
    while (length > size) { length -= lines[start].length + 1; score -= scores[start]; start++; }
    if (score > best) { best = score; bestStart = start; bestEnd = end; }
  }
  return lines.slice(bestStart, bestEnd + 1).join('\n');
}

/** The page's title, headings and parts list, at most maxChars long. Null when there is no parts list. */
export function specTextFromHtml(html: string, maxChars: number): string | null {
  const text = htmlToText(html);
  const titleAt = html.search(/<title/i);
  const title = titleAt < 0 ? '' : htmlToText(html.slice(titleAt, titleAt + 400).split(/<\/title/i)[0]);
  const head = `${title}\n${text.slice(0, 1500)}`;

  if (hasPartsList(densestStretch(text, 7000))) {
    if (text.length + title.length + 1 <= maxChars) return `${title}\n${text}`;
    return `${head}\n...\n${densestStretch(text, maxChars - head.length - 10)}`.slice(0, maxChars);
  }
  const hidden = hiddenSpecLines(html, title).join('\n');
  if (hidden) return `${head}\n\nSpecifications\n${hidden}`.slice(0, maxChars);
  return null;
}

/** Read the page behind a link. Throws SpecPageError when it can't be used. */
export async function readSpecPage(url: URL, maxChars: number): Promise<string> {
  let html: string;
  try {
    html = await fetchPage(url);
  } catch (error) {
    if (error instanceof SpecPageError) throw error;
    const name = (error as { name?: string })?.name;
    throw new SpecPageError('unreadable', name === 'AbortError' || name === 'TimeoutError' ? 'too slow' : `fetch failed ${(error as { code?: string })?.code ?? ''}`.trim());
  }
  const text = specTextFromHtml(html, maxChars);
  if (!text) throw new SpecPageError('unreadable', 'no parts list on the page');
  return text;
}
