// One-off fix (2026-12-05): catalog-bike parts linked to the wrong kind of
// catalog part (a Chain row pointing at a rear derailleur, Brake Levers at a
// front brake...). All came from one save batch on 2026-11-19; today's matching
// never crosses slots. Local, admin only; uses the service-role key.
//   npx tsx scripts/catalog-import/fix-wrong-slots.mts            shows the plan, changes nothing
//   npx tsx scripts/catalog-import/fix-wrong-slots.mts --apply    backs up every touched row, then applies
// For each wrong row, the right part comes from the bike's hand-checked .json
// (scripts/catalog-import/pages, matched by slot name): an existing catalog part
// if one is the same part, else a new one. Riders' bikes made from that catalog
// bike move too, and keep their wear (the components_set_wear_baseline trigger
// zeroes it on a catalog change, so the old numbers are written back).
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';
import { createClient } from '@supabase/supabase-js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
for (const line of readFileSync(join(root, '.env.local'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const { createComponentSlug, isSameCatalogPart } = await import('../../src/lib/master-component-utils.ts');
const { scoreMatch } = await import('../../src/lib/catalog-match.ts');
const { normalizeCassettePart } = await import('../../src/lib/cassette.ts');
const { ADMIN_ALLOWED_EMAILS } = await import('../../src/lib/admin-access.ts');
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
const { data: admin } = await s.from('app_users').select('id').eq('email', ADMIN_ALLOWED_EMAILS[0]).single();
const masters = await all('master_components', 'id,name,brand,series,model,size,system,slug');
const bmc = await all('bike_model_components', 'id,bike_model_id,master_component_id,component_name,system,size');
const comps = await all('components', 'id,equipment_id,master_component_id,name,size,wear_km,wear_hours,adjusted_km,wear_percentage');
const equipment = await all('equipment', 'id,name,master_bike_model_id,brand,model,model_year');
const bikes = await all('bike_models', 'id,brand,model,model_year');
const byId = new Map(masters.map((m) => [m.id, m]));
const slugs = new Set(masters.map((m) => m.slug).filter(Boolean));

// Same slot, ignoring front/rear for tires, rotors, brakes, rims, hubs, skewers (those may share a part).
const kind = (n: string | null | undefined) => {
  const k = (n || '').toLowerCase().trim().replace(/s$/, '');
  const u = k.replace(/^(front|rear)\s+/, '');
  return /^(tire|tyre|rotor|brake|rim|hub|skewer)$/.test(u) ? u : k;
};
const label = (m: any) => [m.brand, m.series, m.model].filter(Boolean).join(' ') || '(blank)';
const bikeLabel = (b: any) => `${b.brand} ${b.model} ${b.model_year}`;

// Hand-checked parts per catalog bike, from <name>.saved (holds the bike id) + <name>.json.
const P = join(here, 'pages');
const checked = new Map<string, any>();
for (const f of readdirSync(P).filter((f) => f.endsWith('.saved'))) {
  const jf = join(P, f.replace(/\.saved$/, '.json'));
  if (existsSync(jf)) checked.set(readFileSync(join(P, f), 'utf8').trim(), JSON.parse(readFileSync(jf, 'utf8')));
}

const created: any[] = [];
function findOrCreate(want: any) {
  const pool = [...masters, ...created];
  const exact = pool.find((m) => isSameCatalogPart(m, want));
  if (exact) return { part: exact, how: 'same part' };
  let best: any = null, bestScore = 0;
  for (const m of pool) { const sc = scoreMatch({ slot: want.name, brand: want.brand, series: want.series, model: want.model, size: want.size }, m); if (sc > bestScore) { best = m; bestScore = sc; } }
  if (best && bestScore >= 90) return { part: best, how: `matched (${bestScore})` };
  const base = createComponentSlug(want) ?? randomUUID(); let slug = base, n = 1;
  while (slugs.has(slug)) slug = `${base}-${++n}`;
  slugs.add(slug);
  const row = { id: randomUUID(), name: want.name, brand: want.brand ?? null, series: want.series ?? null, model: want.model ?? null, size: want.size ?? null, system: want.system, slug, created_by: admin!.id };
  created.push(row);
  return { part: row, how: 'new' };
}

const bikeEquip = (bikeId: string) => {
  const b = bikes.find((x) => x.id === bikeId);
  const n = (v: any) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return new Set(equipment.filter((e) => e.master_bike_model_id === bikeId || (!e.master_bike_model_id && b
    && n(e.brand) === n(b.brand) && n(e.model) === n(b.model) && e.model_year === b.model_year)).map((e) => e.id));
};

const moves: { row: any; to: string }[] = [];
const riderMoves: { c: any; to: string }[] = [];
const skipped: string[] = [];
const report: string[] = [];
for (const row of bmc) {
  const m = byId.get(row.master_component_id);
  if (!m || kind(m.name) === kind(row.component_name)) continue;
  const bike = bikes.find((b) => b.id === row.bike_model_id);
  const page = checked.get(row.bike_model_id);
  const want = page?.components.find((c: any) => c.name === row.component_name);
  if (!want) { skipped.push(`${bikeLabel(bike)}: ${row.component_name} is on ${m.name} ${label(m)}, and the checked file has no ${row.component_name}`); continue; }
  const fixed = normalizeCassettePart({ name: want.name, brand: want.brand ?? null, series: want.series ?? null, model: want.model ?? null, size: want.size ?? null, system: row.system ?? want.system ?? m.system });
  const { part, how } = findOrCreate(fixed);
  moves.push({ row, to: part.id });
  report.push(`${bikeLabel(bike)} | ${row.component_name}: was ${m.name} ${label(m)}  ->  ${part.name} ${label(part)} (${how})`);
  const eq = bikeEquip(row.bike_model_id);
  for (const c of comps) if (eq.has(c.equipment_id) && c.master_component_id === m.id && c.name === row.component_name) {
    riderMoves.push({ c, to: part.id });
    report.push(`    rider bike "${equipment.find((e) => e.id === c.equipment_id)?.name}" moves too (wear kept)`);
  }
}

console.log(report.join('\n'));
if (skipped.length) console.log('\nNot fixed (no checked file to go by):\n  ' + skipped.join('\n  '));
console.log(`\n${moves.length} catalog links moved · ${created.length} new parts · ${riderMoves.length} rider parts moved`);
if (!APPLY) { console.log('\nDry run: nothing changed. Add --apply to do it.'); process.exit(0); }

const bpath = join(process.env.BACKUP_DIR ?? P, `wrong-slots-backup-${Date.now()}.json`);
writeFileSync(bpath, JSON.stringify({ at: new Date().toISOString(), bmc: moves.map((x) => x.row), comps: riderMoves.map((x) => x.c), created }, null, 1));
console.log('Backup:', bpath);
const ok = (r: { error: any }, what: string) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); };
for (const row of created) ok(await s.from('master_components').insert(row), `insert ${label(row)}`);
for (const { row, to } of moves) ok(await s.from('bike_model_components').update({ master_component_id: to }).eq('id', row.id), `move ${row.id}`);
for (const { c, to } of riderMoves) {
  ok(await s.from('components').update({ master_component_id: to }).eq('id', c.id), 'move rider part');
  ok(await s.from('components').update({ wear_km: c.wear_km, wear_hours: c.wear_hours, adjusted_km: c.adjusted_km, wear_percentage: c.wear_percentage }).eq('id', c.id), 'restore wear');
}
console.log('Done.');
