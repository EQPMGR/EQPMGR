// Frame sizes and "by frame size" part text (ROADMAP decision 2026-12-05).
// Spec pages write per-size parts many ways: "70mm (XS); 80mm (S, M)",
// "S: 40mm, M: 40mm, L: 50mm", "165mm (44, 49, 52)", "20mm rise on S1-S2",
// "S/M 40mm, L/XL 50mm", "XS–SM: 100mm". parseByFrameSize reads those into
// { frame size -> value }. Ranges without a breakdown ("80-110mm by size")
// can't be read and are left to the rider.

// Letter sizes in order. SM/MD/LG are other spellings of S/M/L; "M/L" is Trek's ML.
const LETTERS = ['XXS', 'XS', 'S', 'M', 'ML', 'L', 'XL', 'XXL'];
const WHEELS = ['20', '24', '26', '27.5', '29'];
const WORDS: Record<string, string> = {
  'xx-small': 'XXS', 'extra extra small': 'XXS', 'x-small': 'XS', 'extra small': 'XS', 'xsmall': 'XS', small: 'S', sm: 'S',
  medium: 'M', md: 'M', med: 'M', 'medium/large': 'ML', 'm/l': 'ML', ml: 'ML', large: 'L', lg: 'L',
  'x-large': 'XL', 'extra large': 'XL', xlarge: 'XL', 'xx-large': 'XXL', 'extra extra large': 'XXL',
};

/** One frame size in a standard spelling: "XL", "ML", "S3", "54" (cm), or the trimmed text when unknown. */
export function frameSizeKey(label: string | null | undefined): string | null {
  const t = (label || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!t) return null;
  if (WORDS[t]) return WORDS[t];
  const up = t.toUpperCase();
  if (LETTERS.includes(up)) return up;
  if (/^s\d$/.test(t)) return up;
  const cm = t.match(/^(\d{2}(?:\.\d)?)\s*(?:cm)?$/);
  if (cm) return cm[1];
  const inch = t.match(/^(\d{2}(?:\.\d)?)\s*(?:in|"|”)$/);
  if (inch) return `${inch[1]}in`;
  return up;
}

const order = (k: string) => {
  const i = LETTERS.indexOf(k);
  if (i >= 0) return i;
  if (/^S\d$/.test(k)) return 100 + +k[1];
  if (/^\d/.test(k)) return 200 + parseFloat(k);
  return 1000;
};
const sameKind = (a: string, b: string) => Math.floor(order(a) / 100) === Math.floor(order(b) / 100) && order(a) < 1000;

/** Sorts frame sizes smallest first (letters, then S1-S6, then numbers). */
export const sortFrameSizes = (keys: string[]) => [...new Set(keys)].sort((a, b) => order(a) - order(b));

// A single label as written in spec text.
const ONE = String.raw`(?:XXS|XXL|XS|XL|S[1-6]|SM|MD|LG|ML|M\/L|S|M|L|\d{2}(?:\.\d)?(?:\s*cm)?)`;
const LIST = String.raw`${ONE}(?:\s*(?:,|&|and|-|–|to|\/)\s*${ONE})*`;

/** Frame sizes named in a list like "XS, S", "S-M", "MD-XL", "S1-S2", "44, 49, 52", "S/M", "M/L". */
export function expandLabels(text: string, universe: string[] = []): string[] {
  const out: string[] = [];
  const parts = text.replace(/\bM\/L\b/gi, 'ML').split(/\s*(?:,|&|\band\b)\s*/);
  for (const p of parts) {
    const range = p.match(new RegExp(String.raw`^(${ONE})\s*(?:-|–|to)\s*(${ONE})$`, 'i'));
    if (range) {
      const a = frameSizeKey(range[1].replace(/cm$/i, ''))!, b = frameSizeKey(range[2].replace(/cm$/i, ''))!;
      if (!sameKind(a, b)) continue;
      const pool = sortFrameSizes([...universe, ...(order(a) < 100 ? LETTERS.filter((l) => l !== 'ML' || universe.includes('ML')) : []), ...(/^S\d$/.test(a) ? ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'] : []), a, b]);
      for (const k of pool) if (sameKind(k, a) && order(k) >= order(a) && order(k) <= order(b)) out.push(k);
      continue;
    }
    for (const q of p.split('/')) { const k = frameSizeKey(q.replace(/cm$/i, '')); if (k && order(k) < 1000) out.push(k); }
  }
  // 20/24/26/27.5/29 are wheel sizes ("780mm (27.5) / 780mm (29)"), not frame sizes.
  return sortFrameSizes(out.filter((k) => !WHEELS.includes(k)));
}

/**
 * Reads "by frame size" text. `value` is the regex source for the measurement
 * that changes (e.g. a length in mm). Returns each frame size's value, plus the
 * pieces of text that were read (so the caller can take them out).
 */
export function parseByFrameSize(text: string, value: string, universe: string[] = []): { bySize: Record<string, string>; used: string[] } {
  const bySize: Record<string, string> = {};
  const used: string[] = [];
  const put = (labels: string, v: string, whole: string) => {
    const ks = expandLabels(labels, universe);
    if (!ks.length) return;
    for (const k of ks) if (!(k in bySize)) bySize[k] = v.replace(/\s+/g, '');
    used.push(whole);
  };
  const L = LIST;
  const V = `(${value})`;
  const patterns: RegExp[] = [
    new RegExp(String.raw`${V}[^;,()]{0,30}?\(\s*(${L})\s*\)`, 'gi'),                    // 70mm (XS) / 80mm length (S, M)
    new RegExp(String.raw`${V}[^;()]{0,30}?\bon\s+(${L})(?![a-z])`, 'gi'),               // 180mm on M-XL
    new RegExp(String.raw`(?<![a-z0-9])(${L})\s*:\s*${V}`, 'gi'),                        // S: 40mm / XS–SM: 100mm
    new RegExp(String.raw`(?<![a-z0-9.])((?:XXS|XXL|XS|XL|S[1-6]|SM|MD|LG|ML|S|M|L)(?:\s*[\/,-]\s*(?:XXS|XXL|XS|XL|S[1-6]|SM|MD|LG|ML|S|M|L))*)\s+${V}`, 'g'), // S/M 40mm
  ];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const labelsFirst = re === patterns[2] || re === patterns[3];
      put(labelsFirst ? m[1] : m[2], labelsFirst ? m[2] : m[1], m[0]);
    }
  }
  return { bySize, used };
}

/** The value for a rider's frame size ("Large", "56cm", "xl") from a { size: value } map, or null. */
export function pickForFrameSize(bySize: Record<string, string> | null | undefined, frameSize: string | null | undefined): string | null {
  if (!bySize || !frameSize) return null;
  const want = frameSizeKey(frameSize);
  if (!want) return null;
  for (const [k, v] of Object.entries(bySize)) if (frameSizeKey(k) === want) return v;
  return null;
}
