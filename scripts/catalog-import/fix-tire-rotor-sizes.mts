// One-off fix (stage 1 of the size rules, ROADMAP decision 2026-12-05): tires and rotors.
// Local, admin only; uses the service-role key. Needs migration 026 (master_components.details).
//   npx tsx scripts/catalog-import/fix-tire-rotor-sizes.mts            shows the plan, changes nothing
//   npx tsx scripts/catalog-import/fix-tire-rotor-sizes.mts --apply    backs up every touched row, then applies
// Sizes become the one-format size (src/lib/part-size.ts); the rest of the old
// size text moves to the catalog part's details. A catalog tire or rotor is the
// model, and each bike's row keeps the exact size (so the same Maxxis Rekon can
// be 29 x 2.4in on one bike and 27.5 x 2.6in on another). Sizes that can't be
// read are listed and left alone.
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
const { normalizePartSize, bikeContext, isTire, isRotor } = await import('../../src/lib/part-size.ts');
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

const hasDetails = !(await s.from('master_components').select('details').limit(1)).error;
if (APPLY && !hasDetails) throw new Error('master_components.details is missing: push migration 026 first.');
const masters = await all('master_components', `id,name,brand,series,model,size${hasDetails ? ',details' : ''}`);
const bmc = await all('bike_model_components', 'id,bike_model_id,master_component_id,component_name,size');
const comps = await all('components', 'id,equipment_id,master_component_id,name,size,notes');
const bikes = await all('bike_models', 'id,brand,model,model_year');
const byId = new Map(masters.map((m) => [m.id, m]));
const target = (n: string | null | undefined) => isTire(n) || isRotor(n);
const label = (m: any) => [m.brand, m.series, m.model].filter(Boolean).join(' ') || '(blank)';
const bikeLabel = (id: string) => { const b = bikes.find((x) => x.id === id); return b ? `${b.brand} ${b.model} ${b.model_year}` : id; };

// Each bike's wheel size and rotor mount, from its own parts.
const group = (rows: any[], key: string, name: string) => {
  const g = new Map<string, any[]>();
  for (const r of rows) { const m = byId.get(r.master_component_id); (g.get(r[key]) ?? g.set(r[key], []).get(r[key])!).push({ name: r[name], series: m?.series, model: m?.model, size: r.size || m?.size }); }
  return new Map([...g].map(([k, ps]) => [k, bikeContext(ps)]));
};
const catCtx = group(bmc, 'bike_model_id', 'component_name');
const eqCtx = group(comps, 'equipment_id', 'name');

// A catalog tire or rotor is the model (Maxxis Rekon, Shimano RT64); each bike's
// row holds the exact size it uses. The catalog part keeps a size only when every
// bike agrees. A rotor's mount belongs to the model, so every bike's row gets it.
const looksDone = (v: string | null | undefined) => !!v && /^(\d{2,3}(\.\d)? x |650b x |\d{3}mm)/.test(v);
const masterUpdates: { before: any; size: string | null; details: string | null }[] = [];
const bmcSize: { row: any; size: string }[] = [];
const compSize: { row: any; size: string }[] = [];
const unread: string[] = [];
const spread: string[] = [];
for (const m of masters.filter((m) => target(m.name))) {
  const own = normalizePartSize({ ...m }, {});
  const mount = isRotor(m.name) ? own.size?.match(/(Centerlock|6-bolt)$/)?.[1] ?? null : null;
  const fixRow = (r: any, name: string, ctx: any) => {
    const raw = r.size || m.size;
    let v = raw ? normalizePartSize({ name, model: m.model, size: raw }, { ...(ctx ?? {}), rotorMount: mount ?? ctx?.rotorMount }).size : null;
    if (v && isRotor(name) && mount && /^\d{3}mm$/.test(v)) v = `${v}, ${mount}`;
    if (!looksDone(v)) { if (raw) unread.push(`${name} on ${r.bike_model_id ? bikeLabel(r.bike_model_id) : 'a rider bike'}: ${label(m)} [${raw}]`); return r.size; }
    return v;
  };
  const rows = bmc.filter((r) => r.master_component_id === m.id).map((r) => ({ r, v: fixRow(r, r.component_name, catCtx.get(r.bike_model_id)) }));
  const crows = comps.filter((c) => c.master_component_id === m.id).map((c) => ({ r: c, v: fixRow(c, c.name, eqCtx.get(c.equipment_id)) }));
  for (const x of rows) if (x.v !== x.r.size) bmcSize.push({ row: x.r, size: x.v });
  for (const x of crows) if (x.v !== x.r.size) compSize.push({ row: x.r, size: x.v });
  const sizes = [...new Set([...rows, ...crows].map((x) => x.v).filter(looksDone))];
  const size: string | null = sizes.length === 1 ? sizes[0] : sizes.length === 0 && looksDone(own.size) ? own.size! : null;
  // The catalog part's own text, read with a bike's wheel size when it gives none ("2.35in").
  const ctx1 = [...rows.map((x) => catCtx.get(x.r.bike_model_id)), ...crows.map((x) => eqCtx.get(x.r.equipment_id))].find((c: any) => c?.wheel) ?? {};
  const read = looksDone(own.size) ? own : normalizePartSize({ ...m }, { ...ctx1, rotorMount: mount ?? (ctx1 as any).rotorMount });
  let details: string | null = looksDone(read.size) ? read.details ?? null : m.details ?? null;
  if (sizes.length > 1) {
    spread.push(`${label(m)} (${m.name}): ${sizes.join(' | ')}`);
    if (mount && !(details ?? '').includes(mount)) details = [mount, details].filter(Boolean).join(', ');
  }
  if (!looksDone(read.size) && !size && !sizes.length) { if (m.size) unread.push(`${m.name}: ${label(m)} [${m.size}] (catalog part)`); continue; }
  if (size !== m.size || details !== (m.details ?? null)) masterUpdates.push({ before: m, size, details });
}

console.log(`\n1. Catalog parts rewritten: ${masterUpdates.length} of ${masters.filter((m) => target(m.name)).length}`);
for (const u of masterUpdates) console.log(`   ${u.before.name.padEnd(11)} ${label(u.before)} [${u.before.size}]  ->  [${u.size ?? 'differs by bike'}]${u.details ? `  details: ${u.details}` : ''}`);
if (unread.length) console.log(`\nCould not read (left alone, ${unread.length}):\n   ` + unread.join('\n   '));
console.log(`\n2. Per-bike sizes: ${bmcSize.length} catalog-bike rows, ${compSize.length} rider parts`);
for (const x of compSize) console.log(`   rider part ${x.row.id.slice(0, 8)} ${x.row.name}: [${x.row.size ?? ''}] -> [${x.size ?? ''}]`);
if (spread.length) console.log(`\nUsed in different sizes on different bikes (size kept per bike, ${spread.length}):\n   ` + spread.join('\n   '));
// A rider's own extra text in the size field moves to the part's notes.
const noteMoves = compSize.filter((x) => x.row.size && /[a-z]{3,}/i.test(x.row.size.replace(/\b(in|mm|centerlock|c-?lock|6-?bolt|tubeless|tr|tlr)\b/gi, '')))
  .map((x) => ({ row: x.row, notes: [x.row.notes, `Was in the size field: ${x.row.size}`].filter(Boolean).join('\n') }));
if (noteMoves.length) console.log(`\nRider notes kept: ${noteMoves.length}`);
if (!APPLY) { console.log('\nDry run. Add --apply to make these changes.'); process.exit(0); }

const bpath = join(process.env.BACKUP_DIR ?? join(here, 'pages'), `tire-rotor-backup-${Date.now()}.json`);
writeFileSync(bpath, JSON.stringify({ at: new Date().toISOString(), masters: masterUpdates.map((u) => u.before), bmc: bmcSize.map((x) => x.row), comps: compSize.map((x) => x.row) }, null, 1));
console.log('\nBackup:', bpath);
const ok = (r: { error: any }, what: string) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); };
for (const u of masterUpdates) ok(await s.from('master_components').update({ size: u.size, details: u.details }).eq('id', u.before.id), `update ${label(u.before)}`);
for (const x of bmcSize) ok(await s.from('bike_model_components').update({ size: x.size }).eq('id', x.row.id), 'bike size');
for (const x of compSize) ok(await s.from('components').update({ size: x.size }).eq('id', x.row.id), 'rider size');
for (const x of noteMoves) ok(await s.from('components').update({ notes: x.notes }).eq('id', x.row.id), 'rider notes');
console.log('Applied.');
