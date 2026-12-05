// Cassette convention (decided 2026-12-05): a cassette's `size` is only its
// speed count, written "12-speed" (5 to 14); the gear range ("10-51T") is part
// of the model ("CS-M6100-12 10-51T"). Two cassettes with a different speed
// count or range are different parts. Used when saving bikes and replacement
// parts, and by catalog matching.

/** Speed count (5-14) from text like "12sp", "12-speed", "T-Type, 12s", "1x12", "2x8", "10", or a code ending "-12". */
export function cassetteSpeed(text: string | null | undefined): number | null {
  const s = text || '';
  const pick = (n: string | undefined) => (n && +n >= 5 && +n <= 14 ? +n : null);
  return (
    pick(s.match(/(?<![\d-])(\d{1,2})\s*-?\s*(?:speeds?|spd|sp|s)\b/i)?.[1]) ??
    pick(s.match(/\b[123]\s*x\s*(\d{1,2})\b/i)?.[1]) ??
    pick(s.match(/^\s*(\d{1,2})\s*$/)?.[1]) ??
    pick(s.match(/\b[a-z]{1,3}-?[a-z]{0,3}\d{2,4}-(\d{1,2})\b/i)?.[1])
  );
}

/** Gear range written "11-50T", from "11-50", "11x50", "10-51t". Null when there is none. */
export function cassetteRange(text: string | null | undefined): string | null {
  const m = (text || '').match(/\b(\d{1,2})\s*[-x]\s*(\d{2})\s*t?\b/i);
  if (!m) return null;
  const lo = +m[1], hi = +m[2];
  return lo >= 9 && lo <= 14 && hi > lo + 10 ? `${lo}-${hi}T` : null;
}

export const isCassette = (name: string | null | undefined) => /^\s*cassettes?\s*$/i.test(name || '');

/**
 * Rewrites a cassette part to the convention: size = "N-speed" (or empty when
 * unknown), gear range appended to the model. `fallbackSpeed` (from the bike's
 * shifter, derailleur or chain) is used when the cassette itself names none.
 * Other parts are returned unchanged.
 */
export function normalizeCassettePart<T extends { name?: string | null; series?: string | null; model?: string | null; size?: string | null }>(
  part: T,
  fallbackSpeed?: number | null,
): T {
  if (!isCassette(part.name)) return part;
  const model = (part.model || '').trim();
  const speed = cassetteSpeed(part.size) ?? cassetteSpeed(model) ?? cassetteSpeed(part.series) ?? fallbackSpeed ?? null;
  const range = cassetteRange(part.size) ?? cassetteRange(model);
  const modelHasRange = !!cassetteRange(model);
  const newModel = range && !modelHasRange ? `${model} ${range}`.trim() : model;
  return { ...part, model: newModel || null, size: speed ? `${speed}-speed` : null };
}

/** The drivetrain's speed count from the bike's rear shifter, rear derailleur or chain (most common answer). */
export function drivetrainSpeed(parts: { name?: string | null; series?: string | null; model?: string | null; size?: string | null }[]): number | null {
  const votes = new Map<number, number>();
  for (const p of parts) {
    if (!/^(rear shifter|rear derailleur|chain|shifters?)$/i.test((p.name || '').trim())) continue;
    const n = cassetteSpeed(p.size) ?? cassetteSpeed(p.model);
    if (n) votes.set(n, (votes.get(n) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [n, v] of votes) if (best === null || v > votes.get(best)!) best = n;
  return best;
}
