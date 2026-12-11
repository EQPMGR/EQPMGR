// What "size" means on each part type (ROADMAP decision 2026-12-05). Size
// holds only the fitting measurement, the thing that decides whether a
// replacement fits; everything else goes to the catalog part's `details`.
// Drivetrain speeds live in drivetrain.ts.
//   Tires:     "29 x 2.4in", "27.5 x 2.6in", "700 x 38c", "650b x 47mm"
//   Rotors:    "180mm, Centerlock", "160mm, 6-bolt" (just "180mm" when the mount is unknown)
//   Handlebar: "780mm, 31.8mm clamp" (drop bars too: "420mm, 31.8mm clamp")
//   Stem:      "50mm, 31.8mm clamp"
//   Seatpost:  "31.6mm, 150mm travel" (dropper), "27.2 x 350mm" (rigid), or just "27.2mm"
//   Crankset:  "170mm, 32T", "172.5mm, 50/34T"
// Parts that change with frame size: see sizeByFrame() and frame-sizes.ts.
import { normalizeSpeedPart } from '@/lib/drivetrain';
import { parseByFrameSize, sortFrameSizes } from '@/lib/frame-sizes';

type PartText = { name?: string | null; series?: string | null; model?: string | null; size?: string | null; details?: string | null };

export const isTire = (name: string | null | undefined) => /^\s*((front|rear)\s+)?(tire|tyre)s?\s*$/i.test(name || '');
export const isRotor = (name: string | null | undefined) => /^\s*((front|rear)\s+)?(brake\s+)?rotors?\s*$/i.test(name || '');
export const isHandlebar = (name: string | null | undefined) => /^\s*(handle\s*bars?|bars?)\s*$/i.test(name || '');
export const isStem = (name: string | null | undefined) => /^\s*stems?\s*$/i.test(name || '');
export const isSeatpost = (name: string | null | undefined) => /^\s*(seat\s*post|dropper(\s+post)?)s?\s*$/i.test(name || '');
export const isCrankset = (name: string | null | undefined) => /^\s*(crank\s*set|cranks?)s?\s*$/i.test(name || '');
/** Part types whose size is a cockpit or crank measurement (and may change with frame size). */
export const isFitPart = (name: string | null | undefined) => isHandlebar(name) || isStem(name) || isSeatpost(name) || isCrankset(name);

type Read = { size: string; used: string[] } | null;

// Bar clamp: 25.4 / 31.8 / 35, but not "35mm rise".
const CLAMP = /(?<![\d.])(25\.4|31\.8|35)(?:\s*mm)?(?!\s*(?:mm\s*)?(?:rise|reach|drop|length|offset|travel|x\s*\d))(?![\d.])/i;
const clampOf = (s: string) => { const m = s.match(/b\s*:\s*(25\.4|31\.8|35)\s*(?:mm)?/i) ?? s.match(/(25\.4|31\.8|35)\s*(?:mm)?\s*(?:clamp|bar bore|bore)/i) ?? s.match(/\d{3}\s*(?:mm)?\s*x\s*(25\.4|31\.8|35)(?![\d.])(?:\s*mm)?/i) ?? s.match(/(?<![\d.])(25\.4|31\.8|35)\s*x\s*\d{3}\s*mm/i) ?? s.match(CLAMP); return m ? { v: m[1], t: m[0] } : null; };

function handlebarSize(s: string): Read {
  const used: string[] = [];
  const c = clampOf(s); if (c) used.push(c.t);
  const w = s.match(/w\s*:\s*(\d{3})\s*mm/i) ?? s.match(/(?:width\s*)?(?<![\d.\-–])(\d{3})\s*mm(?:\s*width)?(?!\s*(?:rise|drop|reach|-|–))/i) ?? s.match(/(\d{3})\s*x\s*(?:25\.4|31\.8|35)/i);
  const wcm = !w ? s.match(/(?<![\d.-])(3[6-9]|4[0-9])\s*cm\b(?!\s*(?:-|–|\/))/i) : null;
  let width: string | null = null;
  if (w && +w[1] >= 340 && +w[1] <= 860) { width = `${w[1]}mm`; used.push(w[0]); }
  else if (wcm) { width = `${+wcm[1] * 10}mm`; used.push(wcm[0]); }
  const parts = [width, c ? `${c.v}mm clamp` : null].filter(Boolean);
  return parts.length ? { size: parts.join(', '), used } : null;
}

function stemSize(s: string): Read {
  const used: string[] = [];
  const c = clampOf(s); if (c) used.push(c.t);
  const rest = c ? s.replace(c.t, ' ') : s;
  const l = rest.match(/l\s*:\s*(\d{2,3})\s*mm/i) ?? rest.match(/length\s*(\d{2,3})\s*mm/i) ?? rest.match(/(?<![\d.-])(\d{2,3})\s*mm(?:\s*length)?(?!\s*(?:-|–|rise|offset|\())/i);
  let len: string | null = null;
  if (l && +l[1] >= 25 && +l[1] <= 150) { len = `${l[1]}mm`; used.push(l[0]); }
  const parts = [len, c ? `${c.v}mm clamp` : null].filter(Boolean);
  return parts.length ? { size: parts.join(', '), used } : null;
}

function seatpostSize(s: string): Read {
  const used: string[] = [];
  const d = s.match(/(?<![\d.])(25\.4|27\.2|30\.9|31\.6|34\.9)\s*(?:mm)?(?:\s*x\s*(\d{3})\s*mm)?/i);
  if (d) used.push(d[0]);
  const dropper = /dropper|travel/i.test(s);
  const tr = dropper ? s.match(/(?<![\d.-])(\d{2,3})\s*mm\s*(?:\(\s*[^)]*\)\s*)?travel/i) ?? s.match(/travel\s*(\d{2,3})\s*mm/i) : null;
  if (tr) used.push(tr[0]);
  const len = !dropper && !d?.[2] ? s.match(/(?<![\d.-])(2[5-9]\d|[34]\d\d)\s*mm(?:\s*length)?(?!\s*(?:-|–|\())/i) : null;
  if (len) used.push(len[0]);
  if (!d) return tr ? { size: `${tr[1]}mm travel`, used } : null;
  if (tr) return { size: `${d[1]}mm, ${tr[1]}mm travel`, used };
  const l = d[2] ?? len?.[1];
  return { size: l ? `${d[1]} x ${l}mm` : `${d[1]}mm`, used };
}

function cranksetSize(s: string): Read {
  const used: string[] = [];
  const l = s.match(/(?<![\d.\/-])(1[5-8]\d(?:\.5)?)\s*mm(?:\s*(?:length|arms?))?(?!\s*(?:-|–|\/|\())/i) ?? s.match(/(?<![\d.-])(1[5-8]\d(?:\.5)?)\s*mm\s*length/i);
  if (l) used.push(l[0]);
  let rings: string | null = null;
  const two = s.match(/(?<![\d.])(\d{2})\s*\/\s*(\d{2})(?:\s*\/\s*(\d{2}))?\s*t?\b/i);
  const one = s.match(/(?<![\d.\/])(2[4-9]|[345]\d)\s*t\b/i);
  if (two && +two[1] >= 20 && +two[2] >= 20) { rings = `${[two[1], two[2], two[3]].filter(Boolean).map(Number).sort((a, b) => b - a).join('/')}T`; used.push(two[0]); }
  else if (one) { rings = `${one[1]}T`; used.push(one[0]); }
  const parts = [l ? `${l[1]}mm` : null, rings].filter(Boolean);
  return parts.length ? { size: parts.join(', '), used } : null;
}

// [is this type, reader, regex for the value that changes by frame size, how to label that value for the reader]
const FIT_READERS: [(n: string | null | undefined) => boolean, (s: string) => Read, string, (v: string, text: string) => string][] = [
  [isHandlebar, handlebarSize, String.raw`\d{3}\s*mm|\d{2}\s*cm`, (v) => (/cm/.test(v) ? v : `${v} width`)],
  [isStem, stemSize, String.raw`\d{2,3}\s*mm`, (v) => `length ${v}`],
  [isSeatpost, seatpostSize, String.raw`\d{2,3}\s*mm\s*travel(?:\s*\/\s*[\d.]+\s*x\s*\d{3}\s*mm)?(?:,\s*\d{3}\s*mm\s*length)?|\d{2,3}\s*mm(?:\s*length)?`, (v, text) => (/travel/.test(v) ? v : /dropper|travel/i.test(text) ? `${v} travel` : `${v} length`)],
  [isCrankset, cranksetSize, String.raw`1[5-8]\d(?:\.5)?\s*mm`, (v) => v],
];

/**
 * Bar, stem, seatpost and crank sizes that change with frame size. Returns the
 * size for each frame size named in the text (null when none is), the size
 * for frame sizes not listed (or just what they all share, e.g. "31.8mm
 * clamp"), and the leftover text for details.
 */
export function sizeByFrame(name: string | null | undefined, input: string | null | undefined, universe: string[] = []): { base: string | null; bySize: Record<string, string> | null; details: string | null } {
  const reader = FIT_READERS.find(([is]) => is(name));
  const raw = (input || '').trim();
  if (!reader || !raw) return { base: null, bySize: null, details: null };
  const [, read, value, label] = reader;
  // "B:35mm, L:50mm, R:30mm, W:800mm" notation: B = clamp, L = length (not Large), R = rise, W = width, D = drop.
  const text = /\bB\s*:\s*\d/i.test(raw)
    ? raw.replace(/\bL\s*:\s*/g, 'length ').replace(/\bW\s*:\s*/g, 'width ').replace(/\bR\s*:\s*/g, 'rise ').replace(/\bD\s*:\s*/g, 'drop ')
    : raw;
  const { bySize: values, used } = parseByFrameSize(text, value, universe);
  let rest = text;
  for (const u of used) rest = rest.replace(u, ' ');
  const base = read(rest);
  const keys = Object.keys(values);
  let bySize: Record<string, string> | null = null;
  if (keys.length >= 2 || (keys.length === 1 && base)) {
    bySize = {};
    for (const k of keys) { const r = read(`${label(values[k], text)}, ${rest}`); if (r) bySize[k] = r.size; }
    if (!Object.keys(bySize).length) bySize = null;
  }
  return { base: base?.size ?? null, bySize, details: leftovers(rest, base?.used ?? []) };
}

const num = (s: string) => String(+s); // "2.40" -> "2.4", "38" -> "38"

/** Tire size from text like "29x2.4in, EXO", "700x38c", '29"x2.4"', "650Bx2.3", "27.5 x 2.5in". */
export function tireSize(text: string | null | undefined, fallbackWheel?: string | null): { size: string; match: string } | null {
  const s = text || '';
  const m = s.match(/(?:\b(29|27\.5|26)\s*(?:\/|or)\s*)?\b(29|27\.5|26|24|20|16|700|650\s*b?)\s*(?:c\b|in\b|["˝”])?\s*[x×]\s*(\d{1,2}(?:\.\d{1,2})?)\s*(c\b|mm\b|in\b|["˝”])?/i);
  if (m) {
    // "27.5/29x2.35": both wheel sizes listed; the bike's wheel picks one.
    let wheel = (m[1] && fallbackWheel === m[1] ? m[1] : m[2]).toLowerCase().replace(/\s+/g, '');
    const width = m[3];
    if (+width < 5) {                         // inches
      if (wheel === '700') wheel = '29';
      if (wheel === '650b' || wheel === '650') wheel = '27.5';
      return { size: `${wheel} x ${num(width)}in`, match: m[0] };
    }
    if (+width < 18 || +width > 80) return null;
    if (wheel === '29' || wheel === '700') return { size: `700 x ${num(width)}c`, match: m[0] };
    if (wheel === '27.5' || wheel.startsWith('650')) return { size: `650b x ${num(width)}mm`, match: m[0] };
    return { size: `${wheel} x ${num(width)}mm`, match: m[0] };
  }
  // Width only ("2.35in"): needs the wheel from the bike's other tire.
  const w = s.match(/(?<![\d.x×])(\d\.\d{1,2})\s*(?:in\b|["˝”])/i) ?? s.match(/^\s*([12]\.\d{1,2})\b(?!\s*[x×])/);
  if (w && fallbackWheel && /^(29|27\.5|26|24|20)$/.test(fallbackWheel)) return { size: `${fallbackWheel} x ${num(w[1])}in`, match: w[0] };
  return null;
}

/** Rotor diameter + mount from text like "6-bolt, 180mm", "160mm, C-lock", "203mm". */
export function rotorSize(text: string | null | undefined, model?: string | null, fallbackMount?: string | null): { size: string; matches: string[] } | null {
  const s = text || '';
  const d = s.match(/\b(1[2-9]\d|2[0-3]\d)\s*mm\b/i) ?? s.match(/^\s*(1[2-9]\d|2[0-3]\d)\s*$/) ?? (model || '').match(/\b(1[2-9]\d|2[0-3]\d)\s*mm\b/i);
  if (!d) return null;
  const mountRe = /\bcent(?:er|re)\s*-?\s*lock\b|\bc-?lock\b|\b(?:6|six)[\s-]*bolt\b/i;
  const mm = s.match(mountRe);
  const mount = rotorMount(mm?.[0]) ?? rotorMount(model) ?? fallbackMount ?? null;
  const matches = [d[0]].filter((x) => s.includes(x));
  if (mm) matches.push(mm[0]);
  return { size: mount ? `${d[1]}mm, ${mount}` : `${d[1]}mm`, matches };
}

/** "Centerlock" or "6-bolt" from text (hub or rotor), else null. SRAM "CenterLine" is a rotor name, not a mount. */
export function rotorMount(text: string | null | undefined): 'Centerlock' | '6-bolt' | null {
  const s = text || '';
  if (/\bcent(?:er|re)\s*-?\s*lock\b|\bc-?lock\b/i.test(s)) return 'Centerlock';
  if (/\b(?:6|six)[\s-]*bolt\b|\bis\s*mount\b/i.test(s)) return '6-bolt';
  return null;
}

/** What's left of a size text once the measurement is taken out, tidied into "a, b, c" (commas inside brackets kept). */
function leftovers(text: string, used: string[]): string | null {
  let t = text;
  for (const u of used) t = t.replace(u, ' ');
  const parts: string[] = [];
  let cur = '', depth = 0;
  for (const ch of t) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === ';') && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  const tidy = (p: string) => {
    let x = p.replace(/\(\s*\)/g, ' ').replace(/(^|\s)\d{2,3}\s*x(?=\s|$)/g, ' ').replace(/\s+/g, ' ').replace(/^(?:[\s:/&]|[-–](?!\d))+|[\s\-–:/&]+$/g, '');
    if (/^\(.*\)$/.test(x) && !/\)./.test(x.slice(0, -1).slice(x.indexOf(')')))) x = x.slice(1, -1).trim();
    return x;
  };
  const out = parts.map(tidy).filter((p) => /[a-z0-9]/i.test(p) && !/^(27\.5|29|26)(\s*or)?$/i.test(p));
  return out.length ? out.join(', ') : null;
}

const addDetails = (existing: string | null | undefined, extra: string | null) =>
  [existing?.trim(), extra].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('; ') || null;

/** Context from the rest of the bike, for parts that don't say everything themselves. */
export type BikeContext = { speed?: number | null; wheel?: string | null; rotorMount?: string | null; frameSizes?: string[] };

/** Every frame size the bike's parts name (so "S-M" can be read as S, M or S, ML, M as the bike has them). */
export function bikeFrameSizes(parts: PartText[]): string[] {
  const all: string[] = [];
  for (const p of parts) if (isFitPart(p.name)) all.push(...Object.keys(sizeByFrame(p.name, p.size).bySize ?? {}));
  return sortFrameSizes(all);
}

/** The bike's wheel size (from a tire, else a rim, wheel or fork) and rotor mount (from a hub or rotor). */
export function bikeContext(parts: PartText[]): Omit<BikeContext, 'speed'> {
  let wheel: string | null = null, mount: string | null = null;
  for (const p of parts) {
    if (!wheel && isTire(p.name)) wheel = tireSize(p.size)?.size.match(/^(29|27\.5|26|24|20)\b/)?.[1] ?? null;
    if (!wheel && /rim|fork|wheel/i.test(p.name || '')) {
      // Only when one wheel size is named: "27.5 = 37mm offset, 29 = 44mm offset" means it varies by frame size.
      const text = `${p.size ?? ''} ${p.model ?? ''}`;
      const named = new Set([...text.matchAll(/\b(29|27\.5)(?![\d.])/g)].map((x) => x[1]));
      if (named.size === 1) wheel = text.match(/\b(29|27\.5)\s*(?:in\b|["˝”]|er\b)/i)?.[1] ?? null;
    }
    if (!mount && /hub|rotor/i.test(p.name || '')) mount = rotorMount(p.size) ?? rotorMount(p.model);
  }
  return { wheel, rotorMount: mount, frameSizes: bikeFrameSizes(parts) };
}

/**
 * Rewrites a part to the size rules: drivetrain parts get "N-speed"
 * (drivetrain.ts); tires and rotors get their one-format size with the rest of
 * the old size text moved to `details`. A size that can't be read is left as
 * it was. Other part types are returned unchanged (later stages).
 */
export function normalizePartSize<T extends PartText>(part: T, ctx: BikeContext = {}): T & { details?: string | null; sizeVariants?: Record<string, string> } {
  const p: T & { details?: string | null; sizeVariants?: Record<string, string> } = normalizeSpeedPart(part, ctx.speed);
  const raw = (p.size || '').trim();
  if (!raw) return p;
  if (isTire(p.name)) {
    const t = tireSize(raw, ctx.wheel);
    if (!t) return p;
    return { ...p, size: t.size, details: addDetails(p.details, leftovers(raw, [t.match])) };
  }
  if (isRotor(p.name)) {
    const r = rotorSize(raw, p.model, ctx.rotorMount);
    if (!r) return p;
    return { ...p, size: r.size, details: addDetails(p.details, leftovers(raw, r.matches)) };
  }
  if (isFitPart(p.name)) {
    const f = sizeByFrame(p.name, raw, ctx.frameSizes);
    if (!f.base && !f.bySize) return p;
    return { ...p, size: f.base, details: addDetails(p.details, f.details), ...(f.bySize ? { sizeVariants: f.bySize } : {}) };
  }
  return p;
}
