// Finds a bike already in the shared catalog, so riders add that one instead of
// building a duplicate (the Add Bike Model form, the import page, and the save
// itself). The catalog is readable by everyone, so this works from the browser
// or the server.
import type { SupabaseClient } from '@supabase/supabase-js';

export type CatalogBikeHit = {
  id: string;
  brand: string;
  model: string;
  modelYear: number | null;
  parts: number;
  /** Same brand, model and year: saving would be a duplicate. */
  exact: boolean;
};

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const compact = (s: string) => words(s).replace(/ /g, '');
const likeSafe = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** How alike two model names are: 3 same, 2 one contains the other, 1 shares all the shorter's words, 0 no. */
function modelCloseness(a: string, b: string): number {
  const ca = compact(a), cb = compact(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 3;
  if (Math.min(ca.length, cb.length) >= 3 && (ca.includes(cb) || cb.includes(ca))) return 2;
  const wa = words(a).split(' '), wb = words(b).split(' ');
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  return short.length >= 1 && short.join('').length >= 3 && short.every((w) => long.includes(w)) ? 1 : 0;
}

export async function findCatalogBikes(
  supabase: SupabaseClient,
  { brand, model, modelYear }: { brand?: string | null; model?: string | null; modelYear?: number | null },
  limit = 5
): Promise<CatalogBikeHit[]> {
  const b = brand?.trim(), m = model?.trim();
  if (!b || !m || compact(m).length < 2) return [];
  const year = Number.isInteger(modelYear) && (modelYear as number) > 1900 ? (modelYear as number) : null;

  // Same brand, ignoring case and spaces/punctuation ("Rocky Mountain" = "RockyMountain").
  const cb = compact(b);
  const sameBrand = (other: string) => {
    const co = compact(other);
    return co === cb || (Math.min(co.length, cb.length) >= 4 && (co.startsWith(cb) || cb.startsWith(co)));
  };
  const { data, error } = await supabase
    .from('bike_models')
    .select('id, brand, model, model_year')
    .ilike('brand', `${likeSafe(b.slice(0, 1))}%`)
    .limit(2000);
  if (error) throw error;
  const rows = (data ?? []).filter((r: any) => sameBrand(r.brand ?? ''));

  const scored = rows
    .map((r: any) => {
      const closeness = modelCloseness(m, r.model ?? '');
      const sameYear = year != null && r.model_year === year;
      return { r, closeness, sameYear, exact: closeness === 3 && (year == null ? false : sameYear) };
    })
    .filter((x) => x.closeness > 0)
    .sort((x, y) => Number(y.exact) - Number(x.exact) || y.closeness - x.closeness || Number(y.sameYear) - Number(x.sameYear) || (y.r.model_year ?? 0) - (x.r.model_year ?? 0))
    .slice(0, limit);
  if (!scored.length) return [];

  const ids = scored.map((x) => x.r.id);
  const { data: parts } = await supabase.from('bike_model_components').select('bike_model_id').in('bike_model_id', ids);
  const counts = new Map<string, number>();
  for (const p of parts ?? []) counts.set((p as any).bike_model_id, (counts.get((p as any).bike_model_id) ?? 0) + 1);

  return scored.map((x) => ({ id: x.r.id, brand: x.r.brand, model: x.r.model, modelYear: x.r.model_year ?? null, parts: counts.get(x.r.id) ?? 0, exact: x.exact }));
}

/** Thrown by saveBikeModel when the bike is already in the catalog; nothing has been written. */
export class DuplicateBikeError extends Error {
  constructor(public existing: CatalogBikeHit) {
    super(`${existing.brand} ${existing.model}${existing.modelYear ? ` (${existing.modelYear})` : ''} is already in the bike catalog. Add it to your garage instead.`);
    this.name = 'DuplicateBikeError';
  }
}
