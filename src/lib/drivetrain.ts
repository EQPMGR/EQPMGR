// Drivetrain speed convention (decided 2026-12-05). On cassettes, chains, rear
// derailleurs and rear shifters, `size` is only the speed count, written
// "12-speed" (5 to 14). Anything else that tells parts apart goes in the model:
// a cassette's gear range ("CS-M6100-12 10-51T"), and words like T-Type,
// Flattop, Shadow+ or long cage. Other notes ("118L", "with Missing Link",
// "clutch") are dropped. Parts with a different speed count (or, for
// cassettes, gear range) are different parts. Used when saving bikes and
// replacement parts, and by catalog matching.
//
// Front shifters and front derailleurs are left alone: their size describes the
// front (2x, 3x) or the mount (braze-on, 34.9mm clamp), not the rear speeds.

type PartText = { name?: string | null; series?: string | null; model?: string | null; size?: string | null };

/**
 * Speed count (5-14) from text like "12sp", "12-speed", "T-Type, 12s", "1x12",
 * "2x8", "10", a part code ending "-12" or "-8R", or a name that implies it
 * (SRAM Eagle and T-Type are always 12-speed).
 */
export function speedCount(text: string | null | undefined): number | null {
  const s = text || '';
  const pick = (n: string | undefined) => (n && +n >= 5 && +n <= 14 ? +n : null);
  return (
    pick(s.match(/(?<![\d-])(\d{1,2})\s*-?\s*(?:speeds?|spd|sp|s)\b/i)?.[1]) ??
    pick(s.match(/\b[123]\s*x\s*(\d{1,2})\b/i)?.[1]) ??
    pick(s.match(/^\s*(\d{1,2})\s*$/)?.[1]) ??
    pick(s.match(/\b[a-z]{1,3}-?[a-z]{0,3}\d{2,4}-(\d{1,2})[a-z]?\b/i)?.[1]) ??
    (/\b(eagle|t-?type)\b/i.test(s) ? 12 : null)
  );
}
/** @deprecated old name, same function. */
export const cassetteSpeed = speedCount;

/**
 * Speed count from a chain's model code: KMC X11, X10EL, E9S; SRAM PC-1110,
 * PC-951. (KMC Z chains and Shimano Linkglide chains fit several speeds, so
 * they get none.)
 */
export function chainModelSpeed(model: string | null | undefined): number | null {
  const s = model || '';
  const pick = (n: string | undefined) => (n && +n >= 5 && +n <= 14 ? +n : null);
  return pick(s.match(/\b[xe](\d{1,2})(?:\.\d+|[a-z]{0,3}\b)/i)?.[1]) ?? pick(s.match(/\bpc-?(1[0-2]|[6-9])\d{2}\b/i)?.[1]);
}

/** Gear range written "11-50T", from "11-50", "11x50", "10-51t". Null when there is none. */
export function cassetteRange(text: string | null | undefined): string | null {
  const m = (text || '').match(/\b(\d{1,2})\s*[-x]\s*(\d{2})\s*t?\b/i);
  if (!m) return null;
  const lo = +m[1], hi = +m[2];
  return lo >= 9 && lo <= 14 && hi > lo + 10 ? `${lo}-${hi}T` : null;
}

export const isCassette = (name: string | null | undefined) => /^\s*cassettes?\s*$/i.test(name || '');
/** Parts whose size is the speed count. */
export const isSpeedPart = (name: string | null | undefined) =>
  /^\s*(cassettes?|chains?|rear derailleurs?|rear shifters?|shifters?)\s*$/i.test(name || '');

// Words in a size that identify the part, kept by moving them into the model.
const KEEP_WORDS: [RegExp, string][] = [
  [/\bt-?type\b/i, 'T-Type'],
  [/\bflat\s*top\b/i, 'Flattop'],
  [/\bshadow\s*(?:\+|plus)/i, 'Shadow+'],
  [/\blink\s*glide\b/i, 'Linkglide'],
  [/\bsgs\b/i, 'SGS'],
  [/\bgs\b/i, 'GS'],
  [/\blong[\s-]*cage\b/i, 'long cage'],
  [/\bmedium[\s-]*cage\b/i, 'medium cage'],
  [/\bshort[\s-]*cage\b/i, 'short cage'],
];
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9+]/g, '');

/**
 * Rewrites a cassette, chain, rear derailleur or rear shifter to the
 * convention: size = "N-speed" (or empty when unknown), identifying words and
 * a cassette's gear range moved into the model. `fallbackSpeed` (the bike's
 * drivetrain, see drivetrainSpeed) is used when the part itself names none.
 * Other parts are returned unchanged.
 */
export function normalizeSpeedPart<T extends PartText>(part: T, fallbackSpeed?: number | null): T {
  if (!isSpeedPart(part.name)) return part;
  let model = (part.model || '').trim();
  const isChain = /^\s*chains?\s*$/i.test(part.name || '');
  const speed =
    speedCount(part.size) ?? speedCount(model) ?? (isChain ? chainModelSpeed(model) : null) ?? speedCount(part.series) ?? fallbackSpeed ?? null;
  const extra: string[] = [];
  if (isCassette(part.name)) {
    const range = cassetteRange(part.size) ?? cassetteRange(model);
    if (range && !cassetteRange(model)) extra.push(range);
  } else {
    const have = squash(`${part.series ?? ''} ${model}`);
    for (const [re, word] of KEEP_WORDS) if (re.test(part.size || '') && !have.includes(squash(word))) extra.push(word);
  }
  if (extra.length) model = `${model} ${extra.join(' ')}`.trim();
  return { ...part, model: model || null, size: speed ? `${speed}-speed` : null };
}
/** @deprecated old name, same function. */
export const normalizeCassettePart = normalizeSpeedPart;

/** Speed count a speed part states itself (size, then model, then series). */
export function partSpeed(part: PartText): number | null {
  const isChain = /^\s*chains?\s*$/i.test(part.name || '');
  return speedCount(part.size) ?? speedCount(part.model) ?? (isChain ? chainModelSpeed(part.model) : null) ?? speedCount(part.series);
}

/** The drivetrain's speed count from the bike's rear shifter, rear derailleur, chain and cassette (most common answer). */
export function drivetrainSpeed(parts: PartText[]): number | null {
  const votes = new Map<number, number>();
  for (const p of parts) {
    if (!isSpeedPart(p.name)) continue;
    const n = partSpeed(p);
    if (n) votes.set(n, (votes.get(n) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [n, v] of votes) if (best === null || v > votes.get(best)!) best = n;
  return best;
}
