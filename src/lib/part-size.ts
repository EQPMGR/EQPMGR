// What "size" means on each part type (ROADMAP decision 2026-12-05). Size
// holds only the fitting measurement, the thing that decides whether a
// replacement fits; everything else goes to the catalog part's `details`.
// Stage 1: tires and rotors (drivetrain speeds live in drivetrain.ts).
//   Tires:  "29 x 2.4in", "27.5 x 2.6in", "700 x 38c", "650b x 47mm"
//   Rotors: "180mm, Centerlock", "160mm, 6-bolt" (just "180mm" when the mount is unknown)
import { normalizeSpeedPart } from '@/lib/drivetrain';

type PartText = { name?: string | null; series?: string | null; model?: string | null; size?: string | null; details?: string | null };

export const isTire = (name: string | null | undefined) => /^\s*((front|rear)\s+)?(tire|tyre)s?\s*$/i.test(name || '');
export const isRotor = (name: string | null | undefined) => /^\s*((front|rear)\s+)?(brake\s+)?rotors?\s*$/i.test(name || '');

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
    let x = p.replace(/\s+/g, ' ').replace(/^[\s\-–:/&]+|[\s\-–:/&]+$/g, '');
    if (/^\(.*\)$/.test(x) && !/\)./.test(x.slice(0, -1).slice(x.indexOf(')')))) x = x.slice(1, -1).trim();
    return x;
  };
  const out = parts.map(tidy).filter((p) => /[a-z0-9]/i.test(p) && !/^(27\.5|29|26)(\s*or)?$/i.test(p));
  return out.length ? out.join(', ') : null;
}

const addDetails = (existing: string | null | undefined, extra: string | null) =>
  [existing?.trim(), extra].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('; ') || null;

/** Context from the rest of the bike, for parts that don't say everything themselves. */
export type BikeContext = { speed?: number | null; wheel?: string | null; rotorMount?: string | null };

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
  return { wheel, rotorMount: mount };
}

/**
 * Rewrites a part to the size rules: drivetrain parts get "N-speed"
 * (drivetrain.ts); tires and rotors get their one-format size with the rest of
 * the old size text moved to `details`. A size that can't be read is left as
 * it was. Other part types are returned unchanged (later stages).
 */
export function normalizePartSize<T extends PartText>(part: T, ctx: BikeContext = {}): T & { details?: string | null } {
  const p: T & { details?: string | null } = normalizeSpeedPart(part, ctx.speed);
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
  return p;
}
