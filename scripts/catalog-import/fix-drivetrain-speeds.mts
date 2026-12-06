// One-off fix (2026-12-05): speed field on chains, rear derailleurs and rear
// shifters. Local, admin only; uses the service-role key.
//   npx tsx scripts/catalog-import/fix-drivetrain-speeds.mts            shows the plan, changes nothing
//   npx tsx scripts/catalog-import/fix-drivetrain-speeds.mts --apply    backs up every touched row, then applies
// Convention (src/lib/drivetrain.ts): size is only the speed count ("12-speed");
// words that identify the part (T-Type, Flattop, Shadow+, long cage...) move to
// the model; other notes are dropped. A speed the part doesn't state comes from
// the bikes it's on, when they all agree (SPEED below overrides).
// Catalog bikes linked to a part of the wrong speed are pointed at the right one
// (RELINK below), and riders' bikes made from them move too, keeping their wear.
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
const { normalizeSpeedPart, partSpeed, drivetrainSpeed, speedCount, isSpeedPart, isCassette } = await import('../../src/lib/drivetrain.ts');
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

// Speeds to use where the part and its bikes don't settle it (id prefix -> speed;
// 0 = a chain that fits several speeds, so no single speed: each bike's row gets the bike's).
// Checked against the hand-checked spec files on 2026-12-05.
const SPEED: Record<string, number> = {
  '1161c0b2': 7,  // Altus M310 shifter "7 speed" (the 8-speed Verve moves off it)
  '2399f425': 11, // CUES U6000 GS derailleur: Bridge Club, Topstone, Rift Zone are 11-speed
  '6d317812': 10, // CUES U6000 derailleur: Journeyer 1x10
  '319b336a': 10, // CUES U6000 shifter: Marlin 6 Gen 3, Journeyer are 10-speed
  '3f44f668': 11, // microSHIFT Advent derailleur on the 1x11 Talon 1 2027
  '894d0fdf': 12, // Deore derailleur "12sp"
  '945465e9': 10, // CUES U6030 shifter "10-speed"
  'cbe08c2a': 8,  // Altus shifter "2x8"
  '7cdb529d': 11, // KMC X11 is an 11-speed chain; Giant fits it to 10-speed CUES bikes, which is fine
  'ff424ac5': 10, // KMC X10
  '6fe30ed5': 0,  // Shimano Linkglide LG500 chain fits 9, 10 and 11-speed
  'e0611b2c': 0,  // KMC Z7 chain fits 6, 7 and 8-speed
};
// Catalog bikes on a part of the wrong speed: [bike brand, model, year, slot, current part id prefix, target part id prefix or new part].
type NewPart = { brand: string; series: string | null; model: string | null; speed: number };
const RELINK: [string, string, number, string, string, string | NewPart][] = [
  ['Trek', 'Verve 2 Disc', 2020, 'Rear Shifter', '1161c0b2', { brand: 'Shimano', series: 'Altus', model: 'M310', speed: 8 }],
  ['Trek', 'Marlin 6 Gen 3', 2026, 'Rear Derailleur', '2399f425', { brand: 'Shimano', series: 'CUES', model: 'U6000 GS', speed: 10 }],
  ['Marin', 'Rift Zone 1', 2025, 'Rear Derailleur', '6d317812', '2399f425'],       // page: RD-U6000 11-speed GS
  ['Surly', 'Bridge Club', 2026, 'Rear Shifter', '319b336a', '9b620ac3'],          // SL-U6000-11R
  ['Marin', 'Muirwoods', 2025, 'Rear Derailleur', '3f44f668', { brand: 'microSHIFT', series: 'Advent X', model: null, speed: 10 }],
  ['Giant', 'Roam 2 Disc', 2021, 'Rear Derailleur', '894d0fdf', { brand: 'Shimano', series: 'Deore', model: null, speed: 9 }],
  ['Giant', 'Roam 2 Disc', 2021, 'Rear Shifter', 'cbe08c2a', { brand: 'Shimano', series: 'Altus', model: null, speed: 9 }],
  ['Giant', 'Talon 1', 2021, 'Rear Derailleur', '894d0fdf', { brand: 'Shimano', series: 'Deore', model: null, speed: 10 }],
  ['Giant', 'Talon 1', 2021, 'Rear Shifter', 'c503f014', { brand: 'Shimano', series: 'Deore', model: null, speed: 10 }],
  ['Cannondale', 'Topstone 2 CUES 1x', 2026, 'Rear Shifter', '945465e9', { brand: 'Shimano', series: 'CUES', model: 'U6030', speed: 11 }],
];

const { data: admin } = await s.from('app_users').select('id').eq('email', ADMIN_ALLOWED_EMAILS[0]).single();
const masters = await all('master_components', 'id,name,brand,series,model,size,system,slug');
const bmc = await all('bike_model_components', 'id,bike_model_id,master_component_id,component_name,size');
const comps = await all('components', 'id,equipment_id,master_component_id,name,size,notes,is_active,wear_km,wear_hours,adjusted_km,wear_percentage');
const equipment = await all('equipment', 'id,name,master_bike_model_id,brand,model,model_year');
const bikes = await all('bike_models', 'id,brand,model,model_year');
const byId = new Map(masters.map((m) => [m.id, m]));
const slugs = new Set(masters.map((m) => m.slug).filter(Boolean));
const label = (m: any) => [m.brand, m.series, m.model].filter(Boolean).join(' ') || '(blank)';
const bikeLabel = (b: any) => `${b.brand} ${b.model} ${b.model_year}`;
const target = (m: any) => isSpeedPart(m?.name) && !isCassette(m?.name);   // cassettes were done in fix-cassettes

// Each bike's drivetrain speed from its own parts (catalog text + per-bike size).
const bikeParts = new Map<string, any[]>();
for (const r of bmc) { const m = byId.get(r.master_component_id); if (!m) continue; (bikeParts.get(r.bike_model_id) ?? bikeParts.set(r.bike_model_id, []).get(r.bike_model_id)!).push({ name: r.component_name, series: m.series, model: m.model, size: speedCount(r.size) ? r.size : m.size }); }
const catSpeed = new Map([...bikeParts].map(([id, ps]) => [id, drivetrainSpeed(ps)]));
const eqParts = new Map<string, any[]>();
for (const c of comps) if (c.is_active !== false) { const m = byId.get(c.master_component_id); (eqParts.get(c.equipment_id) ?? eqParts.set(c.equipment_id, []).get(c.equipment_id)!).push({ name: c.name, series: m?.series, model: m?.model, size: speedCount(c.size) ? c.size : m?.size }); }
const eqSpeed = new Map([...eqParts].map(([id, ps]) => [id, drivetrainSpeed(ps)]));

// 1. Catalog parts.
const finalSpeed = new Map<string, number | null>();
const masterUpdates: { before: any; model: string | null; size: string | null; how: string }[] = [];
const conflicts: string[] = [];
for (const m of masters.filter(target)) {
  const own = partSpeed(m);
  const ctx = new Map<number, string[]>();
  for (const r of bmc.filter((r) => r.master_component_id === m.id)) { const n = catSpeed.get(r.bike_model_id); const b = bikes.find((x) => x.id === r.bike_model_id); if (n) (ctx.get(n) ?? ctx.set(n, []).get(n)!).push(bikeLabel(b)); }
  for (const c of comps.filter((c) => c.master_component_id === m.id)) { const n = eqSpeed.get(c.equipment_id); if (n) (ctx.get(n) ?? ctx.set(n, []).get(n)!).push(`garage "${equipment.find((e) => e.id === c.equipment_id)?.name}"`); }
  const ctxSpeeds = [...ctx.keys()];
  const override = SPEED[m.id.slice(0, 8)];
  const fallback: number | null = override ?? (ctxSpeeds.length === 1 ? ctxSpeeds[0] : null);
  const fixed = normalizeSpeedPart(override === 0 ? { ...m, size: null } : m, fallback);
  const speed = override === 0 ? null : override ?? speedCount(fixed.size);
  const size = speed ? `${speed}-speed` : null;
  finalSpeed.set(m.id, speed);
  const others = [...ctx].filter(([n]) => n !== speed);
  if ((ctxSpeeds.length > 1 || (speed && others.length)) && override === undefined)
    conflicts.push(`${m.id.slice(0, 8)} ${m.name}: ${label(m)} [${m.size ?? ''}] -> ${size ?? '?'}\n      ` + [...ctx].map(([n, bs]) => `${n}: ${bs.join('; ')}`).join('\n      '));
  if (fixed.model !== m.model || size !== m.size)
    masterUpdates.push({ before: m, model: fixed.model, size, how: override !== undefined ? 'set by hand' : own ? 'own text' : ctxSpeeds.length === 1 ? 'from its bikes' : 'unknown' });
}

// 2. Relinks.
const created: any[] = [];
const relinks: { row: any; to: string }[] = [];
const riderMoves: { c: any; to: string }[] = [];
const relinkReport: string[] = [];
for (const [brand, model, year, slot, fromP, tgt] of RELINK) {
  const bike = bikes.find((b) => b.brand === brand && b.model === model && b.model_year === year);
  if (!bike) throw new Error(`bike not found: ${brand} ${model} ${year}`);
  const row = bmc.find((r) => r.bike_model_id === bike.id && r.component_name === slot && r.master_component_id.startsWith(fromP));
  if (!row) throw new Error(`${brand} ${model} ${year} ${slot} is not on ${fromP}`);
  const from = byId.get(row.master_component_id);
  let to: any;
  if (typeof tgt === 'string') { const hit = masters.filter((m) => m.id.startsWith(tgt)); if (hit.length !== 1) throw new Error(`part ${tgt}: ${hit.length}`); to = hit[0]; }
  else {
    const want = { name: from.name, brand: tgt.brand, series: tgt.series, model: tgt.model, size: `${tgt.speed}-speed`, system: from.system };
    to = created.find((c) => c.brand === want.brand && c.series === want.series && c.model === want.model && c.size === want.size && c.name === want.name);
    if (!to) {
      const base = createComponentSlug(want) ?? randomUUID(); let slug = base, n = 1;
      while (slugs.has(slug)) slug = `${base}-${++n}`;
      slugs.add(slug);
      to = { id: randomUUID(), ...want, slug, created_by: admin!.id };
      created.push(to); finalSpeed.set(to.id, tgt.speed);
    }
  }
  relinks.push({ row, to: to.id });
  relinkReport.push(`${bikeLabel(bike)} ${slot}: ${label(from)} -> ${label(to)} [${to.size ?? `${finalSpeed.get(to.id)}-speed`}]`);
  const n = (v: any) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const eqIds = new Set(equipment.filter((e) => e.master_bike_model_id === bike.id || (!e.master_bike_model_id && n(e.brand) === n(bike.brand) && n(e.model) === n(bike.model) && e.model_year === bike.model_year)).map((e) => e.id));
  for (const c of comps) if (eqIds.has(c.equipment_id) && c.master_component_id === from.id && c.name === slot) {
    riderMoves.push({ c, to: to.id });
    relinkReport.push(`    rider bike "${equipment.find((e) => e.id === c.equipment_id)?.name}" moves too (wear kept)`);
  }
}
const relinkTo = new Map(relinks.map((r) => [r.row.id, r.to]));
const riderTo = new Map(riderMoves.map((r) => [r.c.id, r.to]));

// 3. Per-bike sizes = the speed of the part each row ends up on (else the bike's).
const sizeOf = (partId: string, fallback: number | null | undefined) => { const n = finalSpeed.get(partId) || fallback; return n ? `${n}-speed` : null; };
const bmcSize = bmc.filter((r) => target({ name: r.component_name }) && target(byId.get(r.master_component_id)))
  .map((r) => ({ row: r, size: sizeOf(relinkTo.get(r.id) ?? r.master_component_id, catSpeed.get(r.bike_model_id)) })).filter((x) => x.size !== x.row.size);
const compSize = comps.filter((c) => target(c))
  .map((c) => { const mid = riderTo.get(c.id) ?? c.master_component_id; const fixed = normalizeSpeedPart({ name: c.name, size: c.size }, finalSpeed.get(mid) ?? eqSpeed.get(c.equipment_id)); return { row: c, size: sizeOf(mid, speedCount(fixed.size)) }; })
  .filter((x) => x.size !== x.row.size);

// A rider's own note in the size field ("12spd w/ Wolf Tooth adapter") moves to the part's notes.
const onlySpeed = (t: string) => !t.replace(/\d{1,2}\s*-?\s*(?:speeds?|spd|sp|s)\b|\b[123]\s*x\s*\d{1,2}\b|^\s*\d{1,2}\s*$/gi, '').replace(/[\s,.;:-]/g, '');
const noteMoves = compSize.filter((x) => x.row.size && !onlySpeed(x.row.size))
  .map((x) => ({ row: x.row, notes: [x.row.notes, `Was in the size field: ${x.row.size}`].filter(Boolean).join('\n') }));

// Report.
console.log(`\n1. Catalog parts rewritten: ${masterUpdates.length} of ${masters.filter(target).length}`);
for (const u of masterUpdates) console.log(`   ${u.before.name.padEnd(15)} ${u.before.brand} ${u.before.series ?? '-'} | ${u.before.model ?? '-'} [${u.before.size ?? ''}]  ->  ${u.model ?? '-'} [${u.size ?? 'speed unknown'}]  (${u.how})`);
if (conflicts.length) console.log(`\nParts on bikes of different speeds (${conflicts.length}):\n   ` + conflicts.join('\n   '));
console.log(`\n2. Bikes relinked: ${relinks.length} (new parts: ${created.length})`);
for (const l of relinkReport) console.log('   ' + l);
console.log(`\n3. Per-bike sizes set to the speed: ${bmcSize.length} catalog-bike rows, ${compSize.length} rider parts`);
for (const x of compSize) console.log(`   rider part ${x.row.id.slice(0, 8)} ${x.row.name}: [${x.row.size ?? ''}] -> [${x.size ?? ''}]${noteMoves.some((n) => n.row.id === x.row.id) ? '  (old text kept in notes)' : ''}`);

if (!APPLY) { console.log('\nDry run. Add --apply to make these changes.'); process.exit(0); }

const bpath = join(process.env.BACKUP_DIR ?? join(here, 'pages'), `drivetrain-speed-backup-${Date.now()}.json`);
writeFileSync(bpath, JSON.stringify({ at: new Date().toISOString(), masters: masterUpdates.map((u) => u.before), bmc: [...new Set([...relinks.map((r) => r.row), ...bmcSize.map((x) => x.row)])], comps: [...new Set([...riderMoves.map((r) => r.c), ...compSize.map((x) => x.row)])], created }, null, 1));
console.log('\nBackup:', bpath);
const ok = (r: { error: any }, what: string) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); };
for (const row of created) ok(await s.from('master_components').insert(row), `insert ${label(row)}`);
for (const u of masterUpdates) ok(await s.from('master_components').update({ model: u.model, size: u.size }).eq('id', u.before.id), `update ${label(u.before)}`);
for (const { row, to } of relinks) ok(await s.from('bike_model_components').update({ master_component_id: to }).eq('id', row.id), `relink ${row.id}`);
for (const { c, to } of riderMoves) {
  ok(await s.from('components').update({ master_component_id: to }).eq('id', c.id), 'move rider part');
  ok(await s.from('components').update({ wear_km: c.wear_km, wear_hours: c.wear_hours, adjusted_km: c.adjusted_km, wear_percentage: c.wear_percentage }).eq('id', c.id), 'restore wear');
}
for (const x of bmcSize) ok(await s.from('bike_model_components').update({ size: x.size }).eq('id', x.row.id), 'bike size');
for (const x of compSize) ok(await s.from('components').update({ size: x.size }).eq('id', x.row.id), 'rider size');
for (const x of noteMoves) ok(await s.from('components').update({ notes: x.notes }).eq('id', x.row.id), 'rider notes');
console.log('Applied.');
