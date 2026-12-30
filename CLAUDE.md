# EQPMGR

Equipment manager for cyclists: bikes and accessories, their components, wear estimates, maintenance and work orders, and Strava activity sync. Next.js 15 (App Router) + TypeScript + Supabase (Postgres + RLS), Tailwind, Radix UI.

The codebase was originally built on Firebase and migrated to Supabase; all Firebase/Google code and config was removed on 2026-10-17. Some APIs (the `SupabaseDbAdapter` with `getDoc`/`setDoc`/subcollection paths) still mimic the old document-database style. Supabase is the source of truth. Don't add Google/Firebase services back. (One exception, asked for by Sage 2026-12-29: "Continue with Google" sign-in, which goes through Supabase Auth and adds no Google code or billing.)

## Working with Sage (the owner)

- `ROADMAP.md` holds decisions, phases, open questions and the done log for **both** apps. Read it at the start of a session, and update it in the same PR whenever work lands or a decision is made. Sage relies on it instead of keeping their own lists.
- Sage is new to software development. Explain things in plain language, and interpret loose terminology generously.
- The shop app (`~/Developer/EQPMGRshop`) shares this Supabase database and login system. Any schema or RLS change must be checked against both apps. All migrations live in this repo's `supabase/migrations/`.

## Commands

- `next.config.ts` sets `ignoreBuildErrors`, so Netlify builds succeed even with type errors. Always run the typecheck yourself.

- Dev: `npm run dev -- --hostname 0.0.0.0 --port 3007` (the `dev` script itself is plain `next dev`, so pass the port)
- Typecheck: `npm run typecheck`. Run it after every change. It currently passes clean (`tsc_errors.txt` in the root is stale; ignore it).
- Migrations: `supabase migration list`, `supabase db push`
- No test suite exists.

## Environment

- The Supabase CLI is linked to a **cloud** project (`supabase/.temp/project-ref`). There is no `supabase/config.toml`, so no local Supabase stack. `db push` goes straight to the shared cloud DB.
- The sibling repo `~/Developer/EQPMGRshop` uses the **same cloud database**. Schema and RLS changes here affect it too.
- Env files: `.env.local` (dev), plus `.env`, `.env.production`, `.env.netlify`, `.env.docker`. All are gitignored except the `*.example` files. Never print or commit their values.

## Layout

- `src/app/(app)/`: authenticated app routes: `dashboard`, `equipment`, `settings`, `admin`, `import-text`, `add-bike-model`, `service-providers`, `insurance`, `bike-insights`
- `src/app/api/`: route handlers (`strava/*`, `rides/upload`, `admin/*`, `bike-models`, `provision`, `health`, `weather`, `geocode*`)
- `src/backend/`: backend abstraction (`factory.ts`, `interfaces/`, `supabase/`). Entry point is `@/backend` (`getDb`, `getAuth`, `getServerDb`, ...).
- `src/lib/`: `types.ts` (core data model), `admin-access.ts`, `server-auth.ts`, `supabaseClient.ts` (browser singleton), the component seed data `*-data.ts`, and `wear-simulation.ts`
- `src/services/`: duplicate detection, component helpers, vector search
- `src/context/auth-context.tsx` + `src/hooks/use-auth.ts`: Supabase auth plus the `app_users` profile
- `supabase/migrations/`: schema and RLS. Read these before changing data-access logic.

## Data access: two patterns coexist

1. **`SupabaseDbAdapter`** (`src/backend/supabase/SupabaseDbAdapter.ts`): a Firestore-style API (`getDoc`, `setDoc`, `updateDoc`, `deleteDoc`, `query`, `batch`). It converts camelCase app keys and fields to snake_case for the DB and back on reads. App code stays camelCase and SQL stays snake_case. Preserve this bridge.
2. **Direct Supabase client** (`@/lib/supabaseClient` or `createClient`): recent commits moved several server actions to this. When you use it, you handle snake_case yourself.

Adapter caveats:
- `batch().commit()` runs ops **sequentially, not atomically**. `runTransaction` is also not a real transaction. A failure midway leaves partial writes.
- Writes to `app_users.strava` through the adapter are **blocked on purpose**, because the adapter used to null the field after OAuth. Write the `strava` blob with the direct client.

## Ownership model

- `app_users.id` is the Supabase auth uid. `equipment.user_id` is the single owner column. (`app_user_id` was removed in migration `013`; don't reintroduce it.)
- In the adapter, subcollection paths like `app_users/{uid}/equipment` filter on `user_id` (see `buildParentIdField`).
- `components` has its own `user_id`, but RLS on components checks ownership **through the parent equipment row** (`components.equipment_id → equipment.user_id`).
- `work_orders` match on `user_id` or `service_provider_auth_uid`.
- `work_order_notes` (migration 023) holds a shop's internal notes. Riders can read `work_orders`, so these live apart: service role only, through the shop app's server actions.
- EQPMGRshop shares this database and also uses `equipment.user_id`.

## RLS

RLS enforces permissions, not just app code. A write that "does nothing" with no error is usually a missing policy. Check `supabase/migrations/` before patching app logic.
- `001` sets up select/insert/update policies. Delete policies for `equipment` and `components` come from `012`.
- `011` adds a service-role policy on `app_users` for server-side writes (Strava token exchange).

## Component wear

- Every ride (Strava or manual) is stored once in `rides`. `apply_ride_wear(ride_id)` adds its wear to each part on the bike (migration 016). Never write `wear_percentage` from app code except to reset it.
- Lifespans live in the `wear_baselines` table: road and off-road km, or service hours for suspension and droppers. Parts are matched by regex on "name | brand | series | model" (`match_wear_baseline`). Untracked parts (frame, bars, stems, levers, disc-brake rims) get no wear.
- Distance wear = km × wet × e-bike × hill × rider-weight factors ÷ lifespan for the ride's terrain. Wear can go above 100% (overdue).
  - Hill factor uses metres climbed per km: drivetrain parts ×1.15/1.3/1.5 and brakes ×1.25/1.5/2.0 at 5/15/30 m/km.
  - Weight factor = ((rider kg + bike 12 or 23 kg) / 87) ^ exponent, capped 0.8–1.5. Exponent is 1 for brakes, 0.5 for drivetrain, tires and bearings. Rider weight is snapshotted from `app_users.weight` (kg).
- The `components_set_wear_baseline` trigger sets the baseline and `expected_replacement_km` when a part is added, and resets wear when its catalog part changes. So `replace_component()` and any insert get the right values automatically.
- Learning (migration 017):
  - Parts track `adjusted_km` (road-equivalent km with all factors applied).
  - Wear % = adjusted km ÷ `component_lifespan_km()`, which blends worn-out replacements into the baseline: (n × observed mean + 8 × prior) / (n + 8), level by level from type → brand → series → model, each observation counted once. New `failure` replacements re-judge every part of that type.
  - The latest `component_measurements` chain-stretch reading (since install) overrides the estimate.
  - Replacement events snapshot adjusted km, identity, install time and final stretch.
  - The `report_*` views are service-role only, shown on `/admin/field-data`.
  - Replacement reason `failure` is labelled "Worn out / failed" in the UI; only those count toward lifespans.
- Admin pages must load data in the browser through admin-checked actions or routes, never in server components: the admin gate runs client-side.
- Local dev on this Mac: Node can't verify TLS certificates without `NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem` (Supabase calls and SMTP fail with "fetch failed" / `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`). The live site isn't affected.
- Ride sources (`rides.source`): `strava`, `manual`, `file` (migration 024). File uploads (.FIT/.GPX/.TCX) go to `POST /api/rides/upload` (login required, the rider must own the bike, 100 file rides per rider per 24 h, failing closed). The browser gzips the file; the server unpacks it (capped at 60 MB) and reads it with `src/lib/ride-file.ts`. FIT files use Garmin's `@garmin/fitsdk`, pinned exactly. Its license doesn't allow handing the library out, so never import it in client code. File rides get `external_id` = `<uid>:<sha-256 of the file>`.
- `recordRideAndApplyWear` skips a ride that starts within 5 minutes of one the rider already has, with a distance within 15% (min 1 km), whatever the source. That stops a Strava ride and the same ride's file (or a hand-typed copy) from counting twice. It returns `alreadyRecorded` with `duplicateOf`.
- Weather: `src/lib/ride-weather.ts` (WeatherAPI history, about 7 days back). A ride is wet if ≥0.3 mm falls during it or ≥1 mm in the 12 h before. Strava rides use `start_latlng` and `start_date`; manual rides use the browser location, or the rider marks wet/dry.
- Terrain and e-bike come from Strava's `sport_type` (MountainBikeRide, GravelRide, EBikeRide...), or else the bike's type.

## Build bike from text (import)

- `/import-text` → `POST /api/bike-import` → `src/lib/spec-extract.ts`: Claude **Haiku 5.5** (`@anthropic-ai/sdk`, `messages.parse` + a Zod v4 schema; import `z` from `zod/v4`) maps pasted spec-page text to EQPMGR's part slots (the `BASE_COMPONENTS` names the Add Bike Model form uses). Without `ANTHROPIC_API_KEY`, or on any API error or refusal, it falls back to the rule-based `src/lib/bike-parser.ts`.
- Paste a link (2026-12-20): the same route takes `{ url }` instead of `{ text }`. `src/lib/spec-page.ts` reads the page on the server and hands its text (30,000 characters at most, the parts list first) to the same importer, so no extra AI calls.
  - Safety: it must only ever reach public websites. Bare IPs, odd ports, logins in the link and local names are refused, and every resolved address is checked when connecting, on each redirect (`publicLookup`). Don't swap it for plain `fetch`. Limits: 12 s, 6 MB, 4 redirects. Page scanning avoids backtracking regexes.
  - It identifies itself honestly as `BikeSpecReader/1.0`; don't disguise it as a browser. If a site refuses, the rider is asked to paste the text.
  - Norco, Rocky Mountain and Santa Cruz keep specs as data inside the page (`hiddenSpecLines`), sometimes for several builds; only one build's lines are used. Headings without values don't count as a parts list. Trek's current pages work; some older ones don't.
  - Unreadable pages return 422 `link_unreadable` (bad links 400 `bad_link`), shown beside the box, not as a red toast. They're logged in `bike_imports` with `fallback_reason` "link not read: <site> (<why>)" (visible on Admin → Problems), don't use AI or one of the 10 daily imports, and are capped at 20 per rider per 24 h.
- `src/lib/catalog-match.ts` matches parts to existing `master_components` by brand + part code. It's used on the review screen and when saving, so imports don't create duplicate catalog parts. It's deliberately conservative: a missed match beats a wrong merge.
- `bike_imports` (migration 019) logs every import (method, tokens, duration). Admin → Field data shows the AI spend.
- **Cost guardrails.** `/api/bike-import` is the ONLY web code path that can spend money on the Anthropic API. Keep it that way: no other route, server action or client code may call Anthropic. (The local admin script below is the one other caller. It runs on Sage's machine only and has the same caps.) (The original Firebase build left AI endpoints open and a bot ran up a $16k bill.) The layers:
  1. A verified login is required.
  2. A rider gets 10 imports per 24 h; admins are exempt. The count fails closed: if it can't be checked, the import is refused.
  3. The whole site gets 100 AI imports per 24 h (env `BIKE_IMPORT_SITE_DAILY_LIMIT`). Past that cap, imports use the free parser.
  4. Input is capped at 30,000 characters and output at 8,000 tokens. The SDK retries once and times out after 90 s.
  5. A log row is reserved before the AI call, so parallel requests count against the limits.
  6. Kill switch: set `BIKE_IMPORT_AI_DISABLED=1` in Netlify to turn AI off; the parser still works.
  7. The Anthropic Console monthly spend limit is the hard ceiling, with auto-reload off.
- Model settings: Haiku 5.5 at effort `medium` (env `SPEC_EFFORT`). Eval 2026-10-18: medium scored 100% at about 6.3k output tokens per page; low scored 98% at about 3.9k, but missed parts and added a phantom one.
- Catalog-only saves: admins can save a bike to the shared catalog without it landing in their garage. That's the switch on the Add Bike Model form, or Admin → Build Catalog Bikes (`/import-text?catalog=1`). The server re-checks admin (`saveBikeModelAction({ catalogOnly })`). Every save refuses duplicates by slug (see Duplicate bikes). The save logic lives in `src/lib/bike-model-save.ts` (`saveBikeModel(supabase, { uid, values, addToGarage })`).
- Duplicate bikes (2026-12-12): `CatalogBikeMatches` (`src/components/catalog-bike-matches.tsx`) shows on the Add Bike Model form, on the import page before any AI is used (from the typed brand/model/year), and on the import review. It uses `findCatalogBikes()` (`src/lib/catalog-bike-lookup.ts`): same brand ignoring case and spaces, model equal / contained / sharing all words, any year; exact = same brand, model and year. "Add it to my garage" links to `/equipment?addBike=<id>&brand=<brand>`, which opens Add Bike with that bike picked. `saveBikeModel` refuses an exact duplicate (same slug) before writing anything and throws `DuplicateBikeError`; the action returns `existingBike`.
- Bulk catalog import (local, admin): `scripts/catalog-import/run.mts`. Spec pages go in `scripts/catalog-import/pages/*.txt` (gitignored, with optional `brand:/model:/year:/type:` header lines before `---`).
  - `extract` reads each page once with the AI and writes a `.json`, capped by `--max` (default 20, hard max 50), the site-wide cap and the kill switch. Every call is logged in `bike_imports` under the admin.
  - Review or fix the `.json` files.
  - `save` writes them to the catalog as the admin, skipping bikes already there.
  - A separate Claude session can run this as Sage's catalog assistant: find spec pages, save the text, extract, check the results against the pages, then save.
- Accuracy: `npx tsx scripts/bike-import-eval/run.mts` scores the importer against hand-checked fixtures (`--parser` forces the old parser; baseline 57%). Run it after any prompt or schema change. Each AI run costs a fraction of a cent.
- Bigger accuracy test (local only): `npx tsx scripts/bike-import-eval/pilot.mts` reads the 51 hand-checked catalog pilot pages in `scripts/catalog-import/pages/` (gitignored: makers' text) without hints, like a rider, and counts missing, made-up and wrong-brand parts and chainring mismatches. About $0.17 per full run; `--only <name>` runs one bike. Some "mistakes" are gaps in the checked files (e.g. rotors only given as a size in the brake line); read the details before changing the prompt.
- `slot` is a plain string in the schema on purpose: the SDK passes enums to the API only as a description, so the model can return other names, and a strict enum failed whole imports. `normalizeSlots()` in `spec-extract.ts` maps near misses ("Rear Cogs", "Seat Clamp"), sends unknown names to "Other", and turns a "Grips" entry described as tape into Bar Tape.

- Drivetrain speeds (decided 2026-12-05, `src/lib/drivetrain.ts`): on cassettes, chains, rear derailleurs and rear shifters, `size` is only the speed count, written "12-speed" (5-14). A cassette's gear range goes in the model ("CS-M6100-12 10-51T"); identifying words (T-Type, Flattop, Shadow+, SGS, long cage...) go in the model too; other notes are dropped. Chains that fit several speeds (Shimano Linkglide LG500, KMC Z) have no speed on the catalog part; each bike's row gives the bike's. Saving a bike, adding or replacing a part all apply this, with a missing speed taken from the bike's other drivetrain parts. Catalog matching never joins these parts across speeds, or cassettes across ranges. Front shifters and front derailleurs are left alone (their size is the front setup or the mount). One-off fixes of existing rows: `scripts/catalog-import/fix-cassettes.mts`, `fix-drivetrain-speeds.mts`.

- Part sizes (decided 2026-12-05, ROADMAP Decisions; `src/lib/part-size.ts`): `size` holds only the fitting measurement; the rest of a spec's size text goes to `master_components.details` (migration 026), shown on the part page in both apps. `normalizePartSize(part, ctx)` applies the rules (it calls the drivetrain rules too); saving a bike and adding or replacing a part use it, with `ctx` from the bike's other parts (speed, wheel size from a tire/rim/fork, rotor mount from a hub). Done so far: tires ("29 x 2.4in", "27.5 x 2.6in", "700 x 38c", "650b x 47mm") and rotors ("180mm, Centerlock" / "160mm, 6-bolt"). A catalog tire or rotor is the model; each bike's row (`bike_model_components.size`, `components.size`) holds the exact size, and the catalog part keeps a size only when every bike agrees. `replace_component()` doesn't take details, so `replaceUserComponentAction` fills them in afterwards. One-off fix: `scripts/catalog-import/fix-tire-rotor-sizes.mts`. Bikes whose wheel size changes by frame size (Rocky Mountain, Rift Zone) are still left.
- Sizes by frame size (stage 2, 2026-12-10): handlebar ("780mm, 35mm clamp"), stem ("50mm, 31.8mm clamp"), seatpost ("31.6mm, 150mm travel" / "27.2 x 350mm") and crankset ("170mm, 32T"). When a spec lists values by frame size, `sizeByFrame()` reads them (`src/lib/frame-sizes.ts` parses labels like XS-S, S1-S2, M/L, 52cm, "on L, XL") into `bike_model_components.size_variants` (jsonb, migration 027; keys are frame sizes like "XL", "S2", "56", added after the snake_case key conversion because that lowercases keys). The row's `size` is the default for sizes not listed. The add-bike form offers the catalog bike's frame sizes as a pick list and gives each part its size's version (`pickForFrameSize`). Changing a bike's frame size calls `applyFrameSizeAction` (`src/lib/frame-size-parts.ts`), which only changes parts still showing a catalog size. One-off fix: `scripts/catalog-import/fix-fit-part-sizes.mts` (applied; it refuses to run twice, because a second run would undo the first).
- The rest of the bike (stage 3, 2026-12-12; `otherPartSize()` in `part-size.ts`): rims "29in, 30mm inner, 32H"; hubs "15x110mm Boost, 32H, Centerlock" (rear adds HG / XD / XDR / MicroSpline); fork "29in, 160mm, 44mm offset, 15x110mm Boost"; shock "210 x 55mm"; bottom bracket "BSA 73mm, 24mm" / "PF92, DUB" (also read from the series/model name); brakes "Hydraulic, 4-piston" / "Mechanical disc" / "Rim, caliper" (known hydraulic families are recognised by model, e.g. Shimano MT, SRAM DB/Code, Tektro HD); levers "Hydraulic" / "Mechanical"; saddle width, grip length, bar tape thickness, headset "ZS44/ZS56", seatpost clamp "34.9mm", battery "625Wh", motor "85Nm", chainring "42T". No size (`NO_SIZE`): frame, charger, display, pedals, spokes, lights, racks, fenders and similar; their text goes to details, as does size text with no measurement ("Steel rails", "Lock-on"). Values listed per wheel or frame size on these parts are left as they are. Inner tubes, skewers, front derailleurs and front shifters are untouched. One-off fix: `scripts/catalog-import/fix-other-part-sizes.mts` (applied; refuses a second run).

- Incomplete bikes: `src/lib/incomplete-bikes.ts` compares a garage bike with its catalog model (a part counts as present if it's the same catalog part or the same slot name). Riders see the notice on the bike page (`IncompleteBikeNotice`, actions `getIncompleteBikeAction` / `addMissingCatalogPartsAction`, which re-derive the missing list server-side). Admins see Admin → Incomplete bikes. Thresholds: under 8 parts = incomplete; catalog under 15 = thin.

## Bike transfer (migration 029)

- Seller: `TransferBikeDialog` on the bike page makes a code (`createBikeTransferAction`, `src/app/(app)/transfer/actions.ts`); buyer: `/transfer` (`previewBikeTransferAction`, `acceptBikeTransferAction`). Codes look like `K7QF-9XMB` (`src/lib/bike-transfer.ts`), only the SHA-256 is stored, one open code per bike, 7 days, single use; 10 failed lookups per account per hour, failing closed (`bike_transfer_attempts`). Both tables are service role only.
- `transfer_bike(transfer_id, buyer)` (service role) does the move in one transaction: equipment and its components change `user_id`; Strava link, fit, purchase price and linked gear are cleared; purchase date = today, condition = used. Maintenance log, replacement events, measurements and distance stay with the bike. Rides and work orders stay with the seller. Refused while the bike has an open work order.
- Shop access rule (both apps): the `*_select_shop` policies on equipment, components, component_replacement_events and component_measurements require `wo.user_id = equipment.user_id`, so a shop sees a bike only while the rider who booked its work order still owns it.

## Shop billing (Stripe, built in the shop app)

- Pricing (ROADMAP decision 2026-10-25): C$2 per **Service Ticket**, one per work order, charged when the work order is **created**. Billed monthly for the previous calendar month (Vancouver time). No monthly or setup fee. Promo codes give free tickets (FIRST10 = 10, one code per shop). Riders are always free.
- Migration 020:
  - `shop_billing`: status `setup_needed` / `active` / `past_due` / `paused`, the Stripe customer, free tickets, grace period.
  - `billing_tickets`: one row per work order, written by a `work_orders` trigger.
  - `promo_codes`.
  - Functions: `redeem_promo_code`, `void_billing_ticket` (admin, unbilled tickets only), `billing_cutoff`.
  - Shops can read their own rows but write nothing. Don't put billing fields on `service_providers`: shops can edit that row through RLS. The old `service_providers.stripe_customer_id` column is legacy; `shop_billing` holds the real one.
- Migration 021 adds approval and terms:
  - Riders only see, and can only send work orders to, shops that an admin approved (`shop_billing.approved_at`, Admin → Shop approvals) and that have a working card (status `active` or `past_due`).
  - Server side, `getServiceProviders` filters the list, and the trigger raises `SHOP_NOT_ACCEPTING` for anything else.
  - Shops accept the billing terms before adding a card. The shop repo's `src/lib/billing-terms.ts` holds the text and version; the setup route records `terms_accepted_at` / `terms_version`. Bump the version when the wording changes.
- A paused shop can't receive work orders: the trigger raises `SHOP_PAUSED`, and `submitWorkOrderAction` shows a friendly message. That action also limits junk tickets: one open request per bike per shop, and 5 requests per rider per 24 h.
- The shop app (`src/lib/billing.ts`):
  - Card setup goes through Stripe Checkout (setup mode). The billing portal handles cards and invoices.
  - `/api/stripe/webhook` processes card added → active, `invoice.payment_failed` → past_due plus 5 days of grace, `invoice.paid` → active.
  - The daily `netlify/functions/billing-daily.mts` calls `/api/billing/run`. That pauses shops whose grace ran out and invoices unbilled tickets, one invoice per shop. It's safe to re-run.
  - Our database is the source of truth; Stripe never counts usage.
- Shop-app env: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_TAX_ENABLED=1` once Stripe Tax is set up. Products, prices (lookup keys `service_ticket_cad` / `rental_ticket_cad`) and portal settings come from `scripts/stripe-setup.mts` in the shop repo.

## Insurance leads

- The dashboard's Bicycle Insurance card links to the Oasis Pedal Power form (`/insurance`, BC only), which also covers accident insurance. It emails `insurance@eqpmgr.com` through `src/lib/lead-email.ts`, using the SMTP `EMAIL_HOST` / `EMAIL_PORT` / `EMAIL_USER` / `EMAIL_PASS` settings. (The separate Acci7 accident form was removed 2026-11-12.)
- `sendLead` escapes everything a rider typed and sets reply-to to the rider's email. Each lead is logged in `lead_submissions` (migration 022) with a limit of 3 per rider per form per 24 h, failing closed.
- Pay is per **closed** policy, not per lead (decision 2026-11-12): C$25 per bike policy, C$10 per accident policy, reported by the agent. `lead_submissions` still counts leads sent, so the close rate can be shown to agents in other regions.

## Problem log

- Riders' crashes, script errors and every red error message (destructive toast) are logged in `app_problems` (migration 028, service role only), shown on Admin → Problems (`/admin/problems`, data from `GET /api/admin/problems`, admin only), grouped by message with riders affected. It also lists bike imports that found fewer than 5 parts. Rows older than 90 days are deleted when that page loads.
- Browser side: `reportProblem()` in `src/lib/report-problem.ts`, called from `toast()` in `src/hooks/use-toast.ts` (destructive variant), `src/app/error.tsx` / `global-error.tsx` (friendly crash pages) and `src/components/problem-listener.tsx` (uncaught errors; extension noise skipped). It never throws, sends a message at most once a minute and 20 per page load, and is off on localhost unless `window.__reportProblemsLocally = true`.
- `POST /api/problems` accepts signed-in and signed-out reports, always answers 204, and caps them: 30 per account per hour, 300 signed-out per hour, 3,000 per day site-wide, failing closed. Page paths are stored without query strings, ids replaced by `:id`. Don't log what riders typed.
- Red messages (decided 2026-12-12): red (`variant: 'destructive'`) is only for real failures. Rider hints (pick a bike, fill a field, location or camera blocked) use a normal toast; "not signed in" uses `showSignInToast()` (`src/components/sign-in-toast.tsx`, with a Sign in button). Show caught errors as `description: friendlyError(err, 'fallback'), errorDetail: err` (`src/lib/friendly-error.ts`): riders see plain words, the raw text goes to the log. Sign-in mistakes (wrong password...) stay red with `skipReport: true` (`authMistakeText`).
- The shop app can log to the same table later with `app = 'shop'`.

## Backups

- `.github/workflows/db-backup.yml` makes a nightly `supabase db dump` (roles, schema, data), encrypted with GPG. It's kept 30 days as a GitHub Actions artifact (approved by Sage 2026-10-26). It needs the repository secrets `SUPABASE_DB_URL` (session pooler) and `BACKUP_PASSPHRASE`. Restore steps: `docs/RESTORE.md`.

## Strava

- Shared helpers: `src/lib/strava.ts` (token refresh, activity fetch; saves refreshed tokens with the direct client, because the adapter blocks `strava` writes) and `src/lib/strava-sync.ts` (records a Strava activity on a bike, picks the bike, processes webhook events). Don't add exports for these to `'use server'` files.
- Automatic sync (migration 018, `018_strava_sync.sql`):
  - `POST /api/strava/webhook` stores each event in `strava_webhook_events`, replies at once, and processes it in `after()`. Pending or failed events are retried when the rider opens Settings → Apps.
  - The verify token is derived from `STRAVA_CLIENT_SECRET`.
  - The app's single subscription is switched on or off from Admin → "Automatic Strava sync" (live site only).
  - Bike choice: linked `equipment.strava_gear_id` → unique name match with the Strava bike → the rider's only bike; otherwise the ride is left to assign by hand. Assigning by hand links that Strava bike.
  - Not handled yet: activity update/delete events.
- No email to riders: Sage decided (2026-10-18) the app should not email people. Don't add outbound email or notifications without asking. The exceptions email EQPMGR's own inboxes only: insurance lead forms (2026-10-31, see Insurance leads) and the shop app's new-shop alert (2026-11-17): after onboarding, `POST /api/notify/new-shop` in the shop repo emails `SHOP_ALERT_EMAIL` (shops@eqpmgr.com) once per shop, tracked by `shop_billing.signup_alert_sent_at` (migration 025). The shop app needs `SHOP_ALERT_EMAIL` and the `EMAIL_*` SMTP settings in Netlify; without them it skips the email.

- Tokens live in the `app_users.strava` JSON blob: `accessToken`, `refreshToken`, `expiresAt`, `athleteId`, `processedActivities`.
- Refresh logic is in `src/app/(app)/settings/apps/actions.ts` (it refreshes 5 min before expiry). OAuth exchange is in `src/app/api/strava/token-exchange/route.ts`.
- Sync runs on dashboard and settings loads. Avoid adding refresh triggers: repeated refreshes spam Strava and the logs.

## Admin access

- `src/lib/admin-access.ts` has a single-email allowlist. `src/app/(app)/admin/layout.tsx` gates the UI with `AdminAccessGate`.
- That gate is client-side only. The server enforces access through `src/lib/server-auth.ts`:
  - Route handlers: `requireUser(request)` (bearer token, 401) or `requireAdmin(request)` (also allowlist, 403).
  - Server actions: `verifyUserToken(idToken)` or `verifyAdminToken(idToken)`, which throw. The client passes `await user.getIdToken()` from `useAuth()`.
- **Every `'use server'` export is a public endpoint.** Most actions use the service-role key, which bypasses RLS, so each one must verify the token itself. Never trust a `userId` sent by the client; use the verified uid. Before touching equipment or components, check ownership (see `assertOwnsEquipment` in `equipment/[id]/actions.ts`). Don't put `'use server'` on plain helper modules.
- Not everything under `api/admin/*` is admin-only. `import-text`, `simulate-wear` and `generate-maintenance-schedule` back regular-user features (`requireUser`). `master-component-sync` and `import-feedback-analysis` use `requireAdmin`.
- Add Bike Model is a user feature: the page is `/add-bike-model` (`/admin/add-bike-model` redirects there) and the API is `/api/bike-models`. New models go into the shared catalog with `created_by` set.
- Unguarded on purpose (read-only shared catalog): `getServiceProviders`, `fetchAllMasterComponents`.

## Sign-up, Terms and password reset

- Rider sign-up requires ticking the Terms of Service and Privacy Policy (eqpmgr.com/terms, /privacy). `src/lib/terms.ts` holds the URLs and `TERMS_VERSION`; sign-up stores `terms_version` and `terms_accepted_at` in the user's Supabase metadata. Bump the version when either page changes.
- "Forgot password?" in both apps sends a Supabase reset email back to `/reset-password` on the same site (rider: through the auth adapter's `sendPasswordResetEmail` / `updatePassword`; shop: `auth` from `@/lib/supabase`). Supabase only returns people to sites on Authentication → URL Configuration → Redirect URLs (both live apps are listed; localhost isn't).
- Shop app login state (`src/providers/auth-provider.tsx` in the shop repo): a shop counts as set up when its `service_providers` row has a name and city. Don't use `app_users.onboarding_complete` for that: the row is shared with the rider app.

- Google and Apple sign-in (2026-12-29): `SocialSignIn` (`src/components/social-sign-in.tsx`) on `/login`. A button shows only when its provider is switched on in Supabase (read from the public `/auth/v1/settings`), so switching one on needs no deploy. Riders come back to `/login`, which must be on the Redirect URLs list. Terms acceptance for these accounts is recorded by `/api/provision` on first sign-in. Supabase joins a Google/Apple login to an existing account with the same confirmed email.
- Delete account (2026-12-29): Settings → Profile → `DeleteAccountCard` → `deleteMyAccountAction` → `src/lib/delete-account.ts`. Deleting the `app_users` row removes everything else through `on delete cascade`, then the login goes. **Any new table holding rider data must reference `app_users(id) on delete cascade`** (or `set null` for shared data), or it will be left behind or block deletion. Refused for shop logins, the admin, and riders whose bike is at a shop (`BIKE_AT_SHOP`).

## Bike fit data

- `equipment.fit_data` lengths are always millimetres. `src/lib/fit-units.ts` (identical copy in the shop repo) converts inches in the form both ways and stores the unit chosen as `units`. Older fits have no `units` and were mm. Stem, crank, bar extension and cleat positions are always mm; angles are degrees. The rider app writes snake_case keys through the adapter, the shop's `saveBikeFitAction` writes camelCase; both apps read either.

## Getting-started checklists

- Rider: `src/components/getting-started-card.tsx` on the dashboard. Shop: `src/components/getting-started-card.tsx` in the shop repo. Steps tick from existing data (no tables); hiding is remembered per device in localStorage. The rider card reads only `strava->>athleteId`, never the tokens. While the shop checklist shows, it replaces the shop's "add a card" / "waiting for approval" banners; past-due and paused banners still show.

## Installable app (PWA)

- `public/manifest.json` (start URL `/dashboard`), icons in `public/icons/` (made from the logo in `src/components/logo.tsx`), and `public/sw.js`, registered on the live site only by `src/components/service-worker-register.tsx`.
- The service worker only serves `public/offline.html` when a page load fails. Never make it cache API responses or pages: auth and bike data must always be fresh. Bump `CACHE` in `sw.js` when changing the offline page. `netlify.toml` sends `sw.js` with `Cache-Control: no-cache`.

## Delete flow

`src/app/(app)/equipment/[id]/page.tsx` deletes child `components` rows first, then the `equipment` row, then does `router.push('/equipment')` + `router.refresh()`. Keep that order. It depends on the `012` delete policies.

## Stale and legacy code

- `src/app/strava/page.tsx` is an empty file. (The empty MapMyRide placeholder route was deleted 2026-11-14: MapMyRide is not planned.)
- Some admin seeders may be inactive. Verify before editing.

## Migration history notes

- `008` was originally `enable_rls_on_metadata_tables` (it caused problems and was removed). The database recorded `add_import_text_feedback` as 008, confirmed 2026-10-16, so the old rules were never applied.
- Some policies were created in the dashboard rather than in migrations (for example `component_replacement_events_select_own`). Check `pg_policies` on the live DB before assuming the migrations describe everything.
- `npx tsc` can fail on stale `.next/types` after a build. Delete `.next/types` and re-run.
