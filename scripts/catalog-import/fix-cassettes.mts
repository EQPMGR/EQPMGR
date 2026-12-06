// One-off cassette fix (2026-12-05). Local, admin only; uses the service-role key.
//   npx tsx scripts/catalog-import/fix-cassettes.mts            shows the plan, changes nothing
//   npx tsx scripts/catalog-import/fix-cassettes.mts --apply    backs up every touched row, then applies
// Convention (src/lib/drivetrain.ts): a cassette's size is only its speed count
// ("12-speed", 5-14); the gear range goes in the model ("CS-M6100-12 10-51T").
// 1. Every catalog cassette is rewritten to that convention. Speeds missing from
//    the text come from the part code or the bikes it's on (SPEED below).
// 2. Catalog bikes linked to a cassette with the wrong speed or range (earlier
//    merges ignored both) are pointed at the right one (RELINK below), created
//    if needed.
// 3. The per-bike size on catalog bikes and riders' bikes becomes the speed too.
// Riders' parts keep their catalog part, so their wear is untouched.
import { readFileSync, writeFileSync } from 'fs';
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
const { createComponentSlug } = await import('../../src/lib/master-component-utils.ts');
const { ADMIN_ALLOWED_EMAILS } = await import('../../src/lib/admin-access.ts');
const { normalizeCassettePart, cassetteRange, cassetteSpeed } = await import('../../src/lib/drivetrain.ts');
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

// Speed counts the text doesn't give, from the part code or the bike (id prefix → speed).
const SPEED: Record<string, number> = {
  '146791ce': 8,  // microSHIFT CS-H081 (H08x = 8-speed); bike is 8-speed
  'c6d352af': 12, // SRAM SX (Eagle) 11-50T
  'c8a65cff': 12, // SRAM SX Eagle 11-50T
  '791a5ee9': 8,  // Shimano CS-HG318 on a 2x8 bike
  '3c7eb70c': 9,  // Shimano CS-HG400 11-34T is 9-speed
  'a6291d5a': 10, // Shimano CUES CS-LG400 11-39T on 10-speed bikes
  'b249bef8': 10, // Shimano Tiagra CS-4600 (10-speed); bike is 105 5700
  '2e99dee9': 9,  // microSHIFT CS-H093 (9-speed)
  '42f200be': 11, // microSHIFT Advent MX 11-50T on an 11-speed bike
  '6b423e28': 12, // Shimano Deore M6200 10-51T (12-speed)
};

// Catalog bikes on the wrong cassette: [bike brand, model, year, current part id prefix, target].
// target is an existing part id prefix, or a new part to create.
type NewPart = { brand: string; series: string | null; model: string; speed: number };
const RELINK: [string, string, number, string, string | NewPart][] = [
  ['Giant', 'Talon 1', 2021, '0990739a', { brand: 'Shimano', series: 'Deore', model: '11-42T', speed: 10 }],  // page: 10-speed, 11x42
  ['Giant', 'Revolt 1', 2026, '0beef08d', 'a6291d5a'],     // 11-39T on a 10-speed CUES bike
  ['Specialized', 'Allez Sport', 2026, '28dda917', { brand: 'SunRace', series: null, model: '11-32T', speed: 10 }],
  ['Marin', 'Muirwoods', 2025, '28dda917', { brand: 'SunRace', series: null, model: '11-51T', speed: 10 }],
  ['Trek', 'Marlin 6', 2020, '35a7a03f', { brand: 'Shimano', series: null, model: 'HG31 11-34T', speed: 8 }],
  ['Giant', 'Trance X 2', 2024, '5716c932', '0dbddce6'],   // 10-51T, not 11-51T
  ['Trek', 'Marlin 5', 2020, 'cfd3c658', { brand: 'Shimano', series: null, model: 'HG200 12-32T', speed: 7 }],
  ['Trek', 'Marlin 6 Gen 3', 2026, 'e85e815a', '43dadd9e'], // CUES 10-speed 11-48T
  ['Trek', 'FX 2', 2026, 'e85e815a', '0beef08d'],          // CUES 9-speed 11-46T
  ['Cannondale', 'Synapse 2', 2026, 'e85e815a', 'a6291d5a'], // CUES 10-speed 11-39T
];

const { data: admin } = await s.from('app_users').select('id').eq('email', ADMIN_ALLOWED_EMAILS[0]).single();
const masters = (await all('master_components', 'id,name,brand,series,model,size,system,slug')).filter((m) => m.name === 'Cassette');
const bmc = (await all('bike_model_components', 'id,bike_model_id,master_component_id,component_name,size')).filter((r) => r.component_name === 'Cassette');
const comps = (await all('components', 'id,master_component_id,name,size')).filter((r) => r.name === 'Cassette');
const bikes = await all('bike_models', 'id,brand,model,model_year');
const slugs = new Set((await all('master_components', 'id,slug')).map((m) => m.slug).filter(Boolean));
const byPrefix = (p: string) => { const hit = masters.filter((m) => m.id.startsWith(p)); if (hit.length !== 1) throw new Error(`part ${p}: ${hit.length} matches`); return hit[0]; };

// 1. Catalog cassettes.
const masterUpdates: { before: any; model: string | null; size: string | null }[] = [];
const finalSpeed = new Map<string, number | null>();
for (const m of masters) {
  const fixed = normalizeCassettePart(m, SPEED[m.id.slice(0, 8)] ?? null);
  finalSpeed.set(m.id, cassetteSpeed(fixed.size));
  if (fixed.model !== m.model || fixed.size !== m.size) masterUpdates.push({ before: m, model: fixed.model, size: fixed.size });
}

// 2. Relinks.
const created: any[] = [];
const relinks: { row: any; to: string; label: string }[] = [];
for (const [brand, model, year, fromP, target] of RELINK) {
  const bike = bikes.find((b) => b.brand === brand && b.model === model && b.model_year === year);
  if (!bike) throw new Error(`bike not found: ${brand} ${model} ${year}`);
  const from = byPrefix(fromP);
  const row = bmc.find((r) => r.bike_model_id === bike.id && r.master_component_id === from.id);
  if (!row) throw new Error(`${brand} ${model} ${year} is not on ${fromP}`);
  let to: any;
  if (typeof target === 'string') to = byPrefix(target);
  else {
    const want = { name: 'Cassette', brand: target.brand, series: target.series, model: target.model, size: `${target.speed}-speed`, system: from.system };
    to = created.find((c) => c.brand === want.brand && c.series === want.series && c.model === want.model && c.size === want.size);
    if (!to) {
      const base = createComponentSlug(want) ?? randomUUID(); let slug = base, n = 1;
      while (slugs.has(slug)) slug = `${base}-${++n}`;
      slugs.add(slug);
      to = { id: randomUUID(), ...want, slug, created_by: admin!.id };
      created.push(to);
      finalSpeed.set(to.id, target.speed);
    }
  }
  relinks.push({ row, to: to.id, label: `${brand} ${model} ${year}: ${from.brand} ${from.series ?? ''} ${from.model ?? ''} [${from.size}] -> ${to.brand} ${to.series ?? ''} ${to.model ?? ''}`.replace(/\s+/g, ' ') });
}
const relinkTo = new Map(relinks.map((r) => [r.row.id, r.to]));

// 3. Per-bike sizes = the speed of the part each row ends up on.
const sizeText = (id: string) => { const n = finalSpeed.get(id); return n ? `${n}-speed` : null; };
const bmcSize = bmc.map((r) => ({ row: r, size: sizeText(relinkTo.get(r.id) ?? r.master_component_id) })).filter((x) => x.size !== x.row.size);
const compSize = comps.map((r) => ({ row: r, size: sizeText(r.master_component_id) })).filter((x) => x.size !== x.row.size);

// Report.
console.log(`\n1. Catalog cassettes rewritten: ${masterUpdates.length} of ${masters.length}`);
for (const u of masterUpdates) console.log(`   ${u.before.brand} ${u.before.series ?? '-'} | ${u.before.model ?? '-'} [${u.before.size}]  ->  ${u.model ?? '-'} [${u.size ?? 'speed unknown'}]`);
console.log(`\n2. Bikes relinked: ${relinks.length} (new cassette parts: ${created.length})`);
for (const r of relinks) console.log('   ' + r.label);
console.log(`\n3. Per-bike sizes set to the speed: ${bmcSize.length} catalog-bike rows, ${compSize.length} rider parts`);
for (const x of compSize) console.log(`   rider part ${x.row.id.slice(0, 8)}: [${x.row.size}] -> [${x.size}]`);
const unknown = masterUpdates.filter((u) => !u.size).map((u) => `${u.before.brand} ${u.before.model}`);
if (unknown.length) console.log('\nSpeed unknown (left blank):', unknown.join(', '));
const leftRanges = masters.filter((m) => !cassetteRange(m.model) && !cassetteRange(masterUpdates.find((u) => u.before.id === m.id)?.model)).map((m) => `${m.brand} ${m.series ?? ''} ${m.model ?? ''}`.trim());
if (leftRanges.length) console.log('No gear range known:', leftRanges.join(', '));

if (!APPLY) { console.log('\nDry run. Add --apply to make these changes.'); process.exit(0); }

const backup = { masters, bmc, comps, created };
const bpath = join(process.env.BACKUP_DIR ?? join(here, 'pages'), `cassette-backup-${Date.now()}.json`);
writeFileSync(bpath, JSON.stringify(backup, null, 1)); console.log('\nBackup:', bpath);

if (created.length) { const { error } = await s.from('master_components').insert(created); if (error) throw error; }
for (const u of masterUpdates) { const { error } = await s.from('master_components').update({ model: u.model, size: u.size }).eq('id', u.before.id); if (error) throw error; }
for (const r of relinks) { const { error } = await s.from('bike_model_components').update({ master_component_id: r.to }).eq('id', r.row.id); if (error) throw error; }
for (const x of bmcSize) { const { error } = await s.from('bike_model_components').update({ size: x.size }).eq('id', x.row.id); if (error) throw error; }
for (const x of compSize) { const { error } = await s.from('components').update({ size: x.size }).eq('id', x.row.id); if (error) throw error; }
console.log('Applied.');
