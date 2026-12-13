// One-off fix (stage 3 of the size rules, ROADMAP decision 2026-12-05): rims, hubs,
// forks, shocks, bottom brackets, brakes and levers, saddles, grips, bar tape,
// headsets, seatpost clamps, batteries, motors, chainrings; and the parts with no
// size (frame, charger, display, pedals, spokes, lights...), whose text moves to details.
// Local, admin only; uses the service-role key.
//   npx tsx scripts/catalog-import/fix-other-part-sizes.mts            shows the plan, changes nothing
//   npx tsx scripts/catalog-import/fix-other-part-sizes.mts --apply    backs up every touched row, then applies
// Like stage 1: each bike's row keeps its exact size; the catalog part keeps a
// size only when every bike agrees. Text that can't be read is listed and left alone.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
for (const line of readFileSync(join(root, '.env.local'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const { otherPartSize, isOtherSizedPart, isNoSizePart, bikeContext } = await import('../../src/lib/part-size.ts');
const APPLY = process.argv.includes('--apply');
const backupDir = process.env.BACKUP_DIR ?? join(here, 'pages');
if (existsSync(backupDir) && readdirSync(backupDir).some((f) => f.startsWith('other-part-backup-')) && !process.argv.includes('--again')) {
  console.log('Already applied (a backup exists). A second run would read its own output; restore from the backup first, or pass --again.');
  process.exit(0);
}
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
const masters = await all('master_components', 'id,name,brand,series,model,size,details');
const bmc = await all('bike_model_components', 'id,bike_model_id,master_component_id,component_name,size');
const comps = await all('components', 'id,equipment_id,master_component_id,name,size,notes,is_active');
const bikes = await all('bike_models', 'id,brand,model,model_year');
const byId = new Map(masters.map((m) => [m.id, m]));
const label = (m: any) => [m.brand, m.series, m.model].filter(Boolean).join(' ') || '(blank)';
const bikeLabel = (id: string) => { const b = bikes.find((x) => x.id === id); return b ? `${b.brand} ${b.model} ${b.model_year}` : id; };
const group = (rows: any[], key: string, name: string) => {
  const g = new Map<string, any[]>();
  for (const r of rows) { const m = byId.get(r.master_component_id); (g.get(r[key]) ?? g.set(r[key], []).get(r[key])!).push({ name: r[name], series: m?.series, model: m?.model, size: r.size || m?.size }); }
  return new Map([...g].map(([k, ps]) => [k, bikeContext(ps)]));
};
const catCtx = group(bmc, 'bike_model_id', 'component_name');
const eqCtx = group(comps, 'equipment_id', 'name');
const addDetails = (a: string | null | undefined, b: string | null | undefined) => [a?.trim(), b?.trim()].filter(Boolean).filter((v, i, x) => x.indexOf(v) === i).join('; ') || null;

const masterUpdates: { before: any; size: string | null; details: string | null }[] = [];
const bmcSize: { row: any; size: string | null }[] = [];
const compSize: { row: any; size: string | null }[] = [];
const noteMoves: { row: any; notes: string }[] = [];
const unread: string[] = [];
const keptOnBike: string[] = [];
const counts = new Map<string, { parts: number; unread: number }>();
const count = (n: string, k: 'parts' | 'unread') => { const c = counts.get(n) ?? { parts: 0, unread: 0 }; c[k]++; counts.set(n, c); };

for (const m of masters.filter((m) => isOtherSizedPart(m.name) || isNoSizePart(m.name))) {
  const rows = bmc.filter((r) => r.master_component_id === m.id);
  const crows = comps.filter((c) => c.master_component_id === m.id);
  // Text with no measurement at all ("Steel rails", "Lock-on", "alloy") is details, not a size.
  const noDigits = (v: string | null | undefined, n: string = m.name) => !!v && !/\d/.test(v) && !otherPartSize(n, v, [m.series, m.model].filter(Boolean).join(" "));
  if (isNoSizePart(m.name) || (noDigits(m.size) && rows.every((r) => !r.size || noDigits(r.size, r.component_name)) && crows.every((c) => !c.size || noDigits(c.size, c.name)))) {
    // No size: the catalog part's text (and a bike row's, when it's the only bike) goes to details.
    let details = addDetails(m.details, m.size);
    for (const r of rows) {
      if (!r.size) continue;
      if (rows.length === 1 || r.size === m.size) { details = addDetails(details, r.size); bmcSize.push({ row: r, size: null }); }
      else keptOnBike.push(`${r.component_name} on ${bikeLabel(r.bike_model_id)}: [${r.size}]`);
    }
    for (const c of crows) if (c.size) { compSize.push({ row: c, size: null }); if (c.size !== m.size) noteMoves.push({ row: c, notes: [c.notes, `Was in the size field: ${c.size}`].filter(Boolean).join('\n') }); }
    if (m.size || details !== (m.details ?? null)) { masterUpdates.push({ before: m, size: null, details }); count(m.name, 'parts'); }
    continue;
  }
  const read = (text: string | null | undefined, name: string, ctx: any) => otherPartSize(name, text, [m.series, m.model].filter(Boolean).join(" "), ctx ?? {});
  const rowV = rows.map((r) => { const raw = r.size || m.size; const v = raw ? read(raw, r.component_name, catCtx.get(r.bike_model_id)) : null; if (raw && !v) unread.push(`${r.component_name} on ${bikeLabel(r.bike_model_id)}: [${raw}]`); return { r, raw, v }; });
  const compV = crows.map((c) => { const raw = c.size || m.size; return { r: c, raw, v: raw ? read(raw, c.name, eqCtx.get(c.equipment_id)) : null }; });
  for (const x of rowV) if (x.v && x.v.size !== x.r.size) bmcSize.push({ row: x.r, size: x.v.size });
  for (const x of compV) if (x.v && x.v.size !== x.r.size) {
    compSize.push({ row: x.r, size: x.v.size });
    if (x.r.size && x.v.details) noteMoves.push({ row: x.r, notes: [x.r.notes, `Was in the size field: ${x.r.size}`].filter(Boolean).join('\n') });
  }
  const sizes = [...new Set([...rowV, ...compV].map((x) => x.v?.size).filter(Boolean))] as string[];
  const ctx1 = rowV.map((x) => catCtx.get(x.r.bike_model_id)).find((c: any) => c?.wheel) ?? {};
  const own = m.size ? read(m.size, m.name, ctx1) : null;
  if (m.size && !own && !sizes.length) { unread.push(`${m.name}: ${label(m)} [${m.size}] (catalog part)`); count(m.name, 'unread'); continue; }
  const size = sizes.length === 1 ? sizes[0] : sizes.length === 0 ? own?.size ?? null : null;
  const details = own ? addDetails(m.details, own.details) : addDetails(m.details, m.size); // unreadable own text is kept in details
  if (size !== m.size || details !== (m.details ?? null)) { masterUpdates.push({ before: m, size, details }); count(m.name, 'parts'); }
}

console.log(`\nCatalog parts rewritten: ${masterUpdates.length}; catalog-bike rows: ${bmcSize.length}; rider parts: ${compSize.length} (${noteMoves.length} keep their old text in notes)`);
console.log('\nBy part type (catalog parts rewritten / left alone):');
for (const [n, c] of [...counts].sort((a, b) => b[1].parts - a[1].parts)) console.log(`   ${n.padEnd(18)} ${String(c.parts).padStart(4)} / ${c.unread}`);
console.log('\nCatalog parts:');
for (const u of masterUpdates) console.log(`   ${u.before.name.padEnd(15)} ${label(u.before)} [${u.before.size ?? ''}] -> [${u.size ?? '-'}]${u.details ? `  details: ${u.details}` : ''}`);
console.log('\nRider parts:');
for (const x of compSize) console.log(`   ${x.row.name}: [${x.row.size ?? ''}] -> [${x.size ?? '-'}]`);
if (keptOnBike.length) console.log(`\nNo-size text kept on the bike row (catalog part shared by bikes with different text, ${keptOnBike.length}):\n   ` + keptOnBike.join('\n   '));
if (unread.length) console.log(`\nCould not read (left alone, ${unread.length}):\n   ` + unread.join('\n   '));
if (!APPLY) { console.log('\nDry run. Add --apply to make these changes.'); process.exit(0); }

const bpath = join(backupDir, `other-part-backup-${Date.now()}.json`);
writeFileSync(bpath, JSON.stringify({ at: new Date().toISOString(), masters: masterUpdates.map((u) => u.before), bmc: bmcSize.map((x) => x.row), comps: compSize.map((x) => x.row) }, null, 1));
console.log('\nBackup:', bpath);
const ok = (r: { error: any }, what: string) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); };
for (const u of masterUpdates) ok(await s.from('master_components').update({ size: u.size, details: u.details }).eq('id', u.before.id), `part ${label(u.before)}`);
for (const x of bmcSize) ok(await s.from('bike_model_components').update({ size: x.size }).eq('id', x.row.id), 'bike row');
for (const x of compSize) ok(await s.from('components').update({ size: x.size }).eq('id', x.row.id), 'rider size');
for (const x of noteMoves) ok(await s.from('components').update({ notes: x.notes }).eq('id', x.row.id), 'rider notes');
console.log('Applied.');
