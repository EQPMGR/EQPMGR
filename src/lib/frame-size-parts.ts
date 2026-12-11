// Server-only: give a rider's bike the part sizes for its frame size (crank
// length, bar width, stem length, seatpost travel), from its catalog bike's
// by-size lists (bike_model_components.size_variants, migration 027).
// Only parts still showing a catalog size are changed, so a size the rider
// typed themselves is never overwritten.
import type { SupabaseClient } from '@supabase/supabase-js';
import { pickForFrameSize } from '@/lib/frame-sizes';

const n = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** The catalog bike a garage bike was made from: its link, else the same brand, model and year. */
export async function catalogBikeFor(supabase: SupabaseClient, eq: { master_bike_model_id?: string | null; brand?: string | null; model?: string | null; model_year?: number | null }): Promise<string | null> {
  if (eq.master_bike_model_id) return eq.master_bike_model_id;
  if (!eq.brand || !eq.model) return null;
  const { data } = await supabase.from('bike_models').select('id, brand, model, model_year').ilike('brand', eq.brand).limit(500);
  const hit = (data ?? []).filter((b) => n(b.model) === n(eq.model) && (!eq.model_year || b.model_year === eq.model_year));
  return hit.length === 1 ? hit[0].id : null;
}

/** Updates the bike's parts to its frame size. Returns how many parts changed. Call after checking ownership. */
export async function applyFrameSize(supabase: SupabaseClient, equipmentId: string): Promise<{ changed: number; frameSize: string | null }> {
  const { data: eq, error } = await supabase.from('equipment').select('id, frame_size, master_bike_model_id, brand, model, model_year').eq('id', equipmentId).single();
  if (error) throw error;
  const bikeId = await catalogBikeFor(supabase, eq);
  if (!bikeId || !eq.frame_size) return { changed: 0, frameSize: eq.frame_size ?? null };

  const { data: rows } = await supabase.from('bike_model_components').select('master_component_id, component_name, size, size_variants').eq('bike_model_id', bikeId).not('size_variants', 'is', null);
  if (!rows?.length) return { changed: 0, frameSize: eq.frame_size };
  const { data: parts } = await supabase.from('components').select('id, name, size, master_component_id').eq('equipment_id', equipmentId).eq('is_active', true);

  let changed = 0;
  for (const p of parts ?? []) {
    const row = rows.find((r) => r.master_component_id === p.master_component_id && n(r.component_name) === n(p.name));
    if (!row) continue;
    const variants = row.size_variants as Record<string, string>;
    const want = pickForFrameSize(variants, eq.frame_size);
    if (!want || want === p.size) continue;
    const fromCatalog = !p.size || p.size === row.size || Object.values(variants).includes(p.size);
    if (!fromCatalog) continue;
    const { error: upErr } = await supabase.from('components').update({ size: want }).eq('id', p.id);
    if (upErr) throw upErr;
    changed++;
  }
  return { changed, frameSize: eq.frame_size };
}
