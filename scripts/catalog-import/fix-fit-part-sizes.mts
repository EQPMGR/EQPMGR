// One-off fix (stage 2 of the size rules, ROADMAP decision 2026-12-05): handlebars,
// stems, seatposts and cranksets. Local, admin only; uses the service-role key.
// Needs migration 027 (bike_model_components.size_variants).
//   npx tsx scripts/catalog-import/fix-fit-part-sizes.mts            shows the plan, changes nothing
//   npx tsx scripts/catalog-import/fix-fit-part-sizes.mts --apply    backs up every touched row, then applies
// Each catalog bike's row gets the one-format size (src/lib/part-size.ts) and, when
// the spec lists sizes by frame size, its by-size list (size_variants). The rest
// of the text moves to the catalog part's details. Riders' parts get the size for
// their bike's frame size when it's known, else the bike's size. Text that can't
// be read is listed and left alone.
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
for (const line of readFileSync(join(root, '.env.local'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const { sizeByFrame, isFitPart, bikeFrameSizes } = await import('../../src/lib/part-size.ts');
const { pickForFrameSize } = await import('../../src/lib/frame-sizes.ts');
const APPLY = process.argv.includes('--apply');
const s = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

async function all(t: string, cols = '*') {
  let out: any[] = [];
  for (let f = 0; ; f += 1000) {
    const { data, error } = await s.from(t).select(cols).order('id').range(f, f + 999);
    if (error) throw error;
    out = out.concat(data); if (data.length < 1000) break;
  }
  return out;
}

const hasVariants = !(await s.from('bike_model_components').select('size_variants').limit(1)).error;
if (APPLY && !hasVariants) throw new Error('bike_model_components.size_variants is missing: push migration 027 first.');
// It reads its own output differently (the by-size text is gone), so a second run would undo the first.
const done = hasVariants && (await s.from('bike_model_components').select('id').not('size_variants', 'is', null).limit(1)).data?.length;
if (done) { console.log('Already applied (catalog bikes have sizes by frame size). Restore from the backup before running again.'); process.exit(0); }
const masters = await all('master_components', 'id,name,brand,series,model,size,details');
const bmc = await all('bike_model_components', `id,bike_model_id,master_component_id,component_name,size${hasVariants ? ',size_variants' : ''}`);
const comps = await all('components', 'id,equipment_id,master_component_id,name,size,notes,is_active');
const equipment = await all('equipment', 'id,name,frame_size,master_bike_model_id,brand,model,model_year');
const bikes = await all('bike_models', 'id,brand,model,model_year');
const byId = new Map(masters.map((m) => [m.id, m]));
const label = (m: any) => [m.brand, m.series, m.model].filter(Boolean).join(' ') || '(blank)';
const bikeLabel = (id: string) => { const b = bikes.find((x) => x.id === id); return b ? `${b.brand} ${b.model} ${b.model_year}` : id; };
const same = (a: any, b: any) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Each catalog bike's frame sizes, from all of its by-size parts.
const universe = new Map<string, string[]>();
for (const b of bikes) universe.set(b.id, bikeFrameSizes(bmc.filter((r) => r.bike_model_id === b.id).map((r) => ({ name: r.component_name, size: r.size || byId.get(r.master_component_id)?.size }))));

// 1. Catalog-bike rows.
const rowUpdates: { row: any; size: string | null; variants: Record<string, string> | null }[] = [];
const unread: string[] = [];
const rowResult = new Map<string, { size: string | null; variants: Record<string, string> | null }>();
for (const r of bmc.filter((r) => isFitPart(r.component_name))) {
  const m = byId.get(r.master_component_id);
  const text = r.size || m?.size;
  if (!text) continue;
  const f = sizeByFrame(r.component_name, text, universe.get(r.bike_model_id));
  if (!f.base && !f.bySize) { unread.push(`${r.component_name} on ${bikeLabel(r.bike_model_id)}: [${text}]`); continue; }
  rowResult.set(r.id, { size: f.base, variants: f.bySize });
  if (f.base !== r.size || !same(f.bySize, r.size_variants)) rowUpdates.push({ row: r, size: f.base, variants: f.bySize });
}

// 2. Catalog parts: details from their own text; a size only when every bike agrees and none varies by frame size.
const masterUpdates: { before: any; size: string | null; details: string | null }[] = [];
for (const m of masters.filter((m) => isFitPart(m.name))) {
  const rows = bmc.filter((r) => r.master_component_id === m.id).map((r) => rowResult.get(r.id)).filter(Boolean) as any[];
  const own = m.size ? sizeByFrame(m.name, m.size) : { base: null, bySize: null, details: null };
  const sizes = [...new Set(rows.map((x) => x.size))];
  const varies = rows.some((x) => x.variants) || !!own.bySize;
  const size = varies ? null : rows.length ? (sizes.length === 1 ? sizes[0] : null) : own.base;
  const details = m.size && (own.base || own.bySize) ? own.details : m.details ?? null;
  if (!m.size && !rows.length) continue;
  if (m.size && !own.base && !own.bySize) continue; // nothing readable: leave its text as it is
  if (size !== m.size || (details ?? null) !== (m.details ?? null)) masterUpdates.push({ before: m, size, details });
}

// 3. Riders' parts: their frame size's version, else their own text read the same way.
const n = (v: any) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const catalogBike = (e: any) => e.master_bike_model_id ?? (() => { const h = bikes.filter((b) => n(b.brand) === n(e.brand) && n(b.model) === n(e.model) && b.model_year === e.model_year); return h.length === 1 ? h[0].id : null; })();
const compUpdates: { row: any; size: string; how: string }[] = [];
for (const c of comps.filter((c) => isFitPart(c.name) && c.is_active !== false)) {
  const e = equipment.find((x) => x.id === c.equipment_id);
  const bikeId = e ? catalogBike(e) : null;
  const row = bikeId ? bmc.find((r) => r.bike_model_id === bikeId && r.master_component_id === c.master_component_id && n(r.component_name) === n(c.name)) : null;
  const rr = row ? rowResult.get(row.id) : null;
  const picked = rr?.variants && e?.frame_size ? pickForFrameSize(rr.variants, e.frame_size) : null;
  const ownText = c.size || byId.get(c.master_component_id)?.size;
  const own = ownText ? sizeByFrame(c.name, ownText, bikeId ? universe.get(bikeId) : []) : null;
  const ownPick = own?.bySize && e?.frame_size ? pickForFrameSize(own.bySize, e.frame_size) : null;
  const v = picked ?? ownPick ?? own?.base ?? rr?.size ?? null;
  if (v && v !== c.size) compUpdates.push({ row: c, size: v, how: picked || ownPick ? `frame size ${e?.frame_size}` : 'read' });
}
const onlyMeasure = (t: string) => !/[a-z]{3,}/i.test(t.replace(/\b(mm|cm|clamp|travel|length|width|dropper|stem|bar)\b/gi, ''));
const noteMoves = compUpdates.filter((x) => x.row.size && !onlyMeasure(x.row.size))
  .map((x) => ({ row: x.row, notes: [x.row.notes, `Was in the size field: ${x.row.size}`].filter(Boolean).join('\n') }));

const withVariants = rowUpdates.filter((u) => u.variants);
console.log(`\n1. Catalog-bike rows rewritten: ${rowUpdates.length} (${withVariants.length} with sizes by frame size)`);
for (const u of rowUpdates) console.log(`   ${u.row.component_name.padEnd(9)} ${bikeLabel(u.row.bike_model_id)}: [${u.row.size ?? byId.get(u.row.master_component_id)?.size ?? ''}]\n      -> [${u.size ?? '-'}]${u.variants ? '  by size: ' + Object.entries(u.variants).map(([k, v]) => `${k}=${v}`).join(' | ') : ''}`);
console.log(`\n2. Catalog parts: ${masterUpdates.length}`);
for (const u of masterUpdates) console.log(`   ${u.before.name.padEnd(9)} ${label(u.before)} [${u.before.size ?? ''}] -> [${u.size ?? 'per bike'}]${u.details ? `  details: ${u.details}` : ''}`);
console.log(`\n3. Rider parts: ${compUpdates.length}`);
for (const x of compUpdates) console.log(`   ${x.row.name} on "${equipment.find((e) => e.id === x.row.equipment_id)?.name}": [${x.row.size ?? ''}] -> [${x.size}] (${x.how})${noteMoves.some((nm) => nm.row.id === x.row.id) ? ' (old text kept in notes)' : ''}`);
if (unread.length) console.log(`\nCould not read (left alone, ${unread.length}):\n   ` + unread.join('\n   '));
if (!APPLY) { console.log('\nDry run. Add --apply to make these changes.'); process.exit(0); }

const bpath = join(process.env.BACKUP_DIR ?? join(here, 'pages'), `fit-part-backup-${Date.now()}.json`);
writeFileSync(bpath, JSON.stringify({ at: new Date().toISOString(), bmc: rowUpdates.map((u) => u.row), masters: masterUpdates.map((u) => u.before), comps: compUpdates.map((x) => x.row) }, null, 1));
console.log('\nBackup:', bpath);
const ok = (r: { error: any }, what: string) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); };
for (const u of rowUpdates) ok(await s.from('bike_model_components').update({ size: u.size, size_variants: u.variants }).eq('id', u.row.id), 'bike row');
for (const u of masterUpdates) ok(await s.from('master_components').update({ size: u.size, details: u.details }).eq('id', u.before.id), `part ${label(u.before)}`);
for (const x of compUpdates) ok(await s.from('components').update({ size: x.size }).eq('id', x.row.id), 'rider size');
for (const x of noteMoves) ok(await s.from('components').update({ notes: x.notes }).eq('id', x.row.id), 'rider notes');
console.log('Applied.');
