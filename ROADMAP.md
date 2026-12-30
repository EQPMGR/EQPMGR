# EQPMGR Roadmap

The running list of where things stand: decisions, what's next, open questions, and what's done. Claude keeps this updated as work happens. Covers both apps:

- **Rider app**: this repo, https://eqpmgr.netlify.app
- **Shop app**: `~/Developer/EQPMGRshop` (repo EQPMGR/EQPMGRshop), https://eqpmgrshop.netlify.app

Both apps share one Supabase database and one login system.

_Last updated: 2026-10-17_

**Current status:** alpha. The only real accounts are Sage as a rider and Sage as a test shop, so it's safe to test changes live.

---

## Budget and build rules

Running costs: about $50/month (Strava $18, Claude $32). No income or investors yet, so keep everything lean.

- **Netlify free plan:** 300 credits a month, renewing on the 8th. Each **production** deploy (a merge to `main`) costs 15 credits. Deploy previews on PRs don't use credits.
- Both repos' `netlify.toml` files **skip the build automatically** when a merge changes only docs or migrations.
- **Batch app changes:** finish and test locally (`npm run build`), then merge related PRs together so they share one production build. Use `[skip netlify]` in a merge commit message to skip a build deliberately.
- In Netlify's deploy list, a **skipped** build shows as **"Failed"** ("Canceled build due to no content change"). That's normal and costs nothing.
- Credits: 254 on 2026-10-17. The shop's first Git-based production build on 2026-10-17 used about 15, leaving about 239. The rider skips were free.

---

## How the business works (from the pitch)

| Who | What they get | What EQPMGR earns |
|---|---|---|
| 2026-11-19 | Built (PR pending): incomplete-bike notice for riders and Admin → Incomplete bikes. Also fixed Add Component, which saved parts without their bike or owner (both are required columns, so it should have failed every time). |
| Riders | Free digital twin of their bike, wear alerts from Strava, service history | Nothing directly. The user base is the asset. |
| Repair shops | Digital work orders ("tickets"), customers who care about maintenance | $2 per repair ticket activation |
| Rental shops | Paperless fleet tracking, rental tickets with waivers | $2 per rental ticket activation |
| Manufacturers | Real-world failure and modification data | $15 per bike (5-year subscription) |
| Affiliates | Parts and tools sales recommended by the app | Commission |

**In the code:** a ticket is a row in `work_orders`. Manufacturer data comes from `component_replacement_events`, `component_failures` and the stats views.

---

## Decisions

| Date | Decision |
|---|---|
| 2026-12-29 | **iPhone app: wrap the current app (Capacitor), don't rebuild it.** Goal: easier for beta riders to find and install. Apple Health ride import comes with it (rides without Strava's 999-rider cap, and Apple wants more than a wrapped website). Waiting on the D-U-N-S number (applied for, about 30 days), then the Apple Developer Program. |
| 2026-12-29 | **Deleting an account deletes everything,** including part-replacement history and the rider's past work orders at shops. The shop's billing tickets stay. Refused while a shop has the bike, and for shop logins. |
| 2026-12-26 | **Launch with the current Terms, privacy policy and shop billing terms.** Revisit them before any data product, because the Terms say rider data is never sold. |
| 2026-12-05 | **What "size" means on each part.** Size holds only the fitting measurement, the thing that decides whether a replacement fits. Everything else (casing, TPI, pad compound, rails, damper...) moves to a new **Details** field on catalog parts (needs a migration, checked against the shop app). Parts that change with frame size: the catalog part keeps the by-size list (`size_variants`), and a rider's part gets the one for their bike's frame size (bikes already store it; ask for it when adding a bike). Formats: drivetrain parts (cassette, chain, rear derailleur, rear shifter) "12-speed" (done); **tires** "29 x 2.4in" / "27.5 x 2.6in" / "700 x 38c"; **rotors** "180mm, Centerlock" / "160mm, 6-bolt"; **handlebar** "780mm, 31.8mm clamp"; **stem** "50mm, 31.8mm clamp"; **seatpost** "31.6mm, 150mm travel" or "27.2 x 350mm"; **crankset** "170mm, 32T" / "172.5mm, 50/34T"; **rims** "29in, 30mm inner, 32H"; **hubs** "15x110mm Boost, 32H, Centerlock", rear adds the freehub (HG, XD, MicroSpline); **fork** "29in, 140mm, 44mm offset, 15x110mm Boost"; **rear shock** "210 x 55mm"; **bottom bracket** "BSA 73mm, 24mm" / "PF92, DUB"; **brakes and levers** "Hydraulic, 4-piston" / "Mechanical disc" / "Rim, caliper"; **saddle** width "143mm"; **grips** length, **bar tape** thickness; **headset** "ZS44/ZS56"; **seatpost clamp** "34.9mm"; **battery** "625Wh"; **motor** "85Nm". No size: frame (frame size lives on the bike), charger, display, and other small parts (their text goes to Details). Rollout in stages, each with a dry run Sage checks: (1) Details field + tires + rotors, (2) cockpit + crank with frame-size picks, (3) the rest. |
| 2026-11-18 | **Rental is off the menu for now.** Shops can't pick it in setup or Settings; Rental Tickets stay in the billing code for later. |
| 2026-11-17 | **New-shop alerts:** when a shop finishes signing up, the shop app emails shops@eqpmgr.com (EQPMGR's own inbox) so an admin can approve it in Admin → Shop approvals. Like insurance leads, this is mail to our own inbox only; the apps still never email riders or shops. |
| 2026-11-14 | **Ride sources beyond Strava:** relying on Strava alone caps us at 999 riders until Strava approves more, and its API terms limit how Strava data may be shared or used. So: (1) ride-file upload (.FIT/.GPX/.TCX) now, which covers every bike computer and needs no approval; (2) Garmin Connect Developer Program, applied 2026-11-14 (approval takes weeks); (3) Wahoo, Sage looking into it; (4) MapMyRide skipped (API largely closed, small cycling user base; the empty placeholder route was deleted); (5) Apple Health / Google Health Connect need a native app, so not now. Every ride records its `source` (strava, manual, file), so any future data product can leave out Strava-derived rides. The lawyer should read Strava's current API terms alongside the privacy review. |
| 2026-11-14 | **Wording and website:** always say "bike fitters", never just "fitters", in the apps, site and print. New marketing site on the existing WordPress at Namecheap (eqpmgr.com): the home page splits riders and shops/bike fitters right away. Printed QR codes will point at forwarding links on eqpmgr.com (e.g. /ride, /shop) so cards survive any move of the apps; rebuild all three rack cards with those links and the "bike fitters" wording before printing. |
| 2026-10-18 | **AI cost guardrails:** only `/api/bike-import` may call a paid AI API. Riders get 10 imports a day, the whole site 100 AI imports a day, with a kill switch and an Anthropic Console spend limit (auto-reload off). Prompted by the $16k Firebase/Gemini bill. |
| 2026-12-12 | **Bike transfer.** The seller makes a one-time code (works once, 7 days); the buyer enters it. Moves with the bike: parts and wear, maintenance log, part replacements, chain readings, total distance. Stays with the seller: rides, work orders (they hold the seller's contact details), bike fit. Reset: Strava link, purchase price; purchase date = transfer day, condition = used. Not allowed while a shop job is open. Shops now see a bike only while the rider who booked the job still owns it (replaces the 2026-10-17 "permanently" rule). |
| 2026-10-17 | Once a rider has used a shop, the shop can **view** that bike permanently, but can **change parts only while a work order is open**. (Viewing changed 2026-12-12: only while that rider still owns the bike.) |
| 2026-10-17 | New shops must be **manually approved**. We need an **admin team** (more than one admin) who can approve shops, bulk-add bike models, and fix data. |
| 2026-11-12 | **Insurance leads, revised:** the BC agent handling Oasis leads also sells accident insurance (the Oasis form already asks about it), so the separate Acci7 form is removed. He pays per **closed** policy: C$25 per bike policy, C$10 per accident policy, which he reports and Sage invoices by hand. We still count leads sent (`lead_submissions`) so the close rate can sell the program to agents in other regions. Card text: "Protect yourself and your ride…" |
| 2026-10-31 | **Insurance leads by email:** the Oasis Pedal Power form emails insurance@eqpmgr.com, and a new Acci7 accident insurance form (name, address, phone, email) emails acci7@eqpmgr.com. Sage invoices partners for leads manually for now. These go to EQPMGR's own inboxes only; riders still get no email from the app. |
| 2026-10-25 | **Go-live rules:** riders only see shops that an admin approved **and** that have a working card on file. Shops accept billing terms before adding a card. Tax: under BC's C$10k small-seller threshold PST registration isn't needed yet. GST/PST are collected and remitted once registered: add the numbers in Stripe → Tax, then set `STRIPE_TAX_ENABLED=1`. |
| 2026-10-25 | **Shop pricing:** C$2 per **Service Ticket** (repair or fit work order), charged when the work order is **created**; no monthly fee, minimum or setup fee. **Rental Tickets** later, as a separate line on the same monthly bill. Promo code **FIRST10** = 10 free Service Tickets. Riders are free forever. Business: BC-incorporated, bills in CAD; sales tax by the shop's location (Stripe Tax; registrations to confirm with an accountant). Failed payment: notify the shop, 5-day grace, then pause new work orders. |
| 2026-10-17 | Billing was never really set up. Superseded 2026-10-25 (pricing chosen). |
| 2026-10-17 | Riders must **accept the Terms & Conditions at signup** (a checkbox). |
| 2026-10-16 | `equipment.user_id` is the only owner column (`app_user_id` removed). |
| 2026-10-16 | Add Bike Model is for all riders, not just admins. |

---

## Phases

### Phase 1: Close the security holes ✅ done 2026-10-17
- [x] Rider app: every API route and server action checks who's logged in (PRs #6, #7)
- [x] Rider app: one owner column for bikes (PR #8, migration 013)
- [x] Shop app: billing endpoint requires the shop's own login (shop PR #1)
- [x] Shop app: "replace part" requires a shop login **and** an open work order for that bike (shop PR #1)
- [x] Shop app: remove unused, unprotected server actions (shop PR #1)
- [x] Database: make component stats server-only (migration 014, PR #9)

### Phase 2: Make the repair ticket work end to end (first revenue) ✅ shipped 2026-10-17
- [x] Rider app: work order submission fixed. The server looks up the shop and bike, stores consent as true/false, and sets `service_provider_auth_uid`. Shops without a login get a friendly "not taking online bookings yet".
- [x] Database: shops can view a bike (parts and history included) once they've had any work order for it (migration 015)
- [x] One shared "replace part" routine in the database (`replace_component`), used by both apps. It's atomic, archives the old part, logs it, and records replacement events plus failure data, which feed the lifespan stats.
- [x] Shop app: bike page rebuilt on Supabase (it was still using removed Firebase code). Shop log entries go through a guarded server action.
- [x] One status list in both apps: New → Customer Contacted → … → Bike Ready → Completed / Cancelled. The rider's dashboard shows open orders.
- [x] Admin "add shop" form fixed (it was writing a non-existent `name` column; shop IDs are now uuids)
- [x] First real work order created by Sage (rider → test shop) 2026-10-17. Found and fixed: a crash when a shop has no services saved, and Supabase logos not loading.
- [ ] **Sage to finish testing:** As the shop, find the order, open the bike, replace a part, and set status. As the rider, check the bike's log.
- [ ] Decide which status counts as a billable "activation"
- [ ] Notifications (email) when a work order is created or changes status

### Go-live checklist (2026-10-25)
- [x] Shop approval (Admin → Shop approvals), billing terms checkbox, hide shops without a card (migration 021, go-live batch)
- [x] Nightly encrypted database backup to GitHub Actions (approved 2026-10-26); **Sage:** add the `SUPABASE_DB_URL` and `BACKUP_PASSPHRASE` secrets, then run it once from the Actions tab
- [x] Custom SMTP for sign-up/password emails: confirmed on 2026-11-17 (Supabase → Authentication → Emails: sends from the no-reply mailbox via the eqpmgr.com mail server; limit 30 emails/hour). Same day, added both apps to Authentication → URL Configuration → Redirect URLs (`https://eqpmgr.netlify.app/**`, `https://eqpmgrshop.netlify.app/**`). The list was empty, so shop sign-up confirmation links were landing in the rider app. Site URL stays the rider app.
- [ ] **Sage:** get a regular business card onto Netlify (prepaid isn't accepted) so the sites don't stop if credits run out
- [x] Terms for launch: settled (2026-12-26, see Decisions)
- [ ] Tax: once registered, add GST/PST numbers in Stripe Tax and set `STRIPE_TAX_ENABLED=1` on eqpmgrshop
- [x] Stripe live 2026-12-26: live key, prices (`stripe-setup.mts --live`), live webhook and `STRIPE_WEBHOOK_SECRET` in Netlify, shop app redeployed. Checked with a real card on Sage's Awesome Bike Shop (turned active). Still to see: the first real monthly invoice. The shop app's local `STRIPE_SECRET_KEY` is blank on purpose; use a sandbox key only when changing billing code. Before the pilot: hide the practice shop, Sage's Awesome Bike Shop (Admin → Shop approvals → Revoke).
- [ ] Check the first scheduled billing run in Netlify's function logs (`billing-daily`)
- [ ] Strava: 999 athletes allowed, 6,000 requests a day; ask Strava for more before about 750 riders

### Insurance leads (built 2026-10-31, in the go-live batch)
- [x] Oasis form now emails insurance@eqpmgr.com (was sage@), with escaped fields and a reply-to to the rider; Acci7 card + form → acci7@eqpmgr.com; 3 leads per rider per form per day (migration 022)
- [x] Email login fixed 2026-11-01: the app sends from a dedicated no-reply mailbox (`EMAIL_USER` in Netlify + `.env.local`; keep the address out of repo files, Netlify secret scanning fails the build). Test emails to insurance@ and acci7@ were accepted.
- [x] Live test 2026-11-08: one test lead through each form; both logged as sent (2 test rows in `lead_submissions`: leave them out when invoicing)
- [x] Shipped 2026-11-12 (PR #16): branch `fix/oasis-lead-counter`. The live Oasis form sends the email, then shows "Submission Failed" because it updates a `counters` table that doesn't exist, so riders may resubmit. `lead_submissions` already does that counting.
- [x] Both test leads confirmed in the inboxes by Sage (2026-11-08). Oasis form no longer puts an email in First Name (same branch).
- [x] Shipped 2026-11-12 (shop PR #6): shop branch `fix/work-order-sheet-buttons`: Print Work Order and Update Status on the work order panel now work
- [x] Shop app: "Add Note" on the work order panel saves internal notes riders can't see (same shop branch)
- [x] Migration 023 (`work_order_notes`) applied 2026-11-12 before merging that shop branch, or notes will fail to load and save. Tested in a rolled-back transaction 2026-11-09.
- [x] Acci7 card, page and form removed; Bicycle Insurance card now reads "Protect yourself and your ride…" (branch `fix/oasis-lead-counter`, 2026-11-12). The acci7@ mailbox is no longer used by the app.
- [ ] Maybe: Admin page to enter the closed policies the agent reports each month, next to leads sent, showing close rate and what's owed (C$25 bike / C$10 accident)

### Phase 3: Admins, shop approval, consent
- [ ] Admin roles in the database (replace the single-email allowlist)
- [ ] Shop status: pending → approved → suspended. Riders only see approved shops.
- [ ] Admin screens: approve shops, bulk bike-model import, data fixes
- [ ] T&C checkbox at signup, storing which version was accepted and when
- [ ] Anonymized data-sharing consent (see the open question about the terms below)
- [ ] One home for all database changes: move the shop app's migrations into this repo
- [x] Firebase/Google removed from the shop app (2026-10-17)
- [ ] Shop app cleanup: CLAUDE.md, its 21 pre-existing type errors

### Ride-based wear ✅ built 2026-10-18 (migration 016)
- [x] Researched baseline lifespans for every part type, stored in the `wear_baselines` table (road / off-road km, or service hours)
- [x] Every Strava or manual ride is stored once; wear = km ÷ lifespan, ×1.5 for wet rides on rain-sensitive parts, ×1.5 on the drivetrain for e-bikes
- [x] Hills (metres climbed per km, from Strava or entered by hand) and rider weight (from the profile) add wear to the drivetrain and brakes. These multipliers are reasoned estimates, not published data.
- [x] Rain detection from the ride's time and place (WeatherAPI history, about 7 days back), including "rode after it rained"
- [x] Frames, bars, stems, levers and disc-brake rims no longer get fake wear
- [x] Replaced the old wear simulator with a "Log a ride" form
- [ ] Time-based items: tubeless sealant (every 4 months), brake bleed (yearly), suspension lowers service (50 h). Needs a small "service reminders" feature.
- [ ] Weather for rides older than 7 days (Open-Meteo archive, or a paid WeatherAPI plan)
- [ ] Show each part's baseline and remaining km/hours on the part page
- [x] Parts track adjusted road-equivalent km; lifespans blend in real replacement data automatically (baseline = 8 observations), from part type down to exact model (migration 017)
- [x] Chain stretch measurements by riders and shops (part page, and at replacement); a measurement overrides the estimate
- [x] Reports: learned lifespans, chain care vs cassette/chainring/jockey life, model vs measured chain wear (admin → Field data)
- [x] Fixed: /admin/import-feedback rendered data on the server for anyone (2026-10-18)
- [x] Fixed: refreshed Strava tokens were never saved (the adapter blocks `strava` writes), so every request refreshed again
- [ ] Later: re-fit the wet/hill/weight multipliers from data (needs a few hundred replacements)
- [ ] Later: per-rider calibration from stretch measurements (e.g. "your chains wear 1.3x faster")

### Build bike from text ⏳ built 2026-10-18, ready to ship
- [x] AI extraction (Claude Haiku 5.5) with a strict schema mapped to EQPMGR part slots; falls back to the old parser
- [x] Catalog matching by brand + part code (no duplicate parts), "already in catalog" bike check
- [x] Review screen (found / matched / new / double-check) before the form
- [x] Usage log, AI spend card, and cost guardrails (10/day per rider, 100 AI/day for the site, kill switch, size caps)
- [x] API key set up; accuracy 100% on the test set (old parser: 57%)
- [ ] **Sage:** set a monthly spend limit in the Anthropic Console and turn auto-reload off
- [x] Admin catalog building: "Catalog only" switch and Admin → Build Catalog Bikes (nothing lands in the admin's garage); local bulk-import script for a Claude catalog assistant
- [x] Seed popular models with the bulk script: 50-bike pilot saved 2026-11-19 (catalog now 54 bikes). Lessons:
  - Cost about $0.003 per bike (Haiku 5.5, ~3.5k input / ~5.8k output tokens, ~20 s each); 52 AI calls cost about $0.17. A few hundred more bikes would cost about $1–2 in AI; the real cost is finding and reading pages.
  - The AI never invented parts. Its repeat mistakes, fixed by hand: a "front shifter" on 1x bikes (7), a missing rear shifter on 2x bikes (2), chainring size dropped from the crankset (~12), house brands put in the wrong field. Worth a prompt tweak plus an eval fixture.
  - One call failed because the AI returned a part slot name the schema rejects; it fell back to the parser and a retry worked.
  - Sites: Trek, Specialized, Cannondale, Giant and Santa Cruz only show specs after the page runs in a browser (no plain download). Giant and Santa Cruz hide some models behind old-year URLs; the Santa Cruz Heckler page has no spec list. Kona, Devinci, Surly and some Rocky Mountain pages don't say the model year (2026 assumed). Several makers' pages leave out parts (e.g. Trek FX 2 chain, Devinci Spartan shock, Rocky Mountain rotors); those stay blank.
- [x] Salsa Flyway catalog entry (added by a rider, 3 parts) now has the 25 parts of the base Flyway C Rival XPLR SUS build, swapped in place 2026-11-19 (same entry, so the rider's bike stays linked). The rider's own bike still has only its 3 parts (frame, rigid fork, headset; 1 ride).
- [ ] Decide: fill in the rest of that rider's Flyway parts? There's no "add missing parts from the catalog" feature; riders add parts one at a time (Add Component). Their fork differs from the catalog build, so ask them which build they have before copying anything.
- [x] **Incomplete-bike notice (rider)** (idea from Sage, 2026-11-19; built 2026-11-19, PR pending): a bike's page shows "Your bike seems incomplete" when it lacks parts its catalog model has, or has fewer than 8 parts. "Review missing parts" lists the catalog parts it doesn't have, all ticked; the rider unticks what they don't have and adds the rest (0% wear, lifespans set by the database). A part counts as present if the bike has that catalog part or any part in the same slot, so a different fork isn't offered again. Riders can hide the notice per bike (remembered on the device).
- [x] **Incomplete-bike alert (us)** (built 2026-11-19, PR pending): Admin → Incomplete bikes lists garage bikes missing parts (rider, bike, "3 of 25", which parts) and catalog bikes with fewer than 15 parts.
- [ ] Decide: how we tell a rider once we fix their catalog entry. Built so far: no email; the notice on their bike page appears by itself once the catalog has the parts. If that's not visible enough, the next step would be a dashboard banner. Email only if Sage makes an exception to the no-rider-email decision.
- [ ] Sage: after deploy, open the Salsa Flyway rider's bike in Admin → Incomplete bikes (it should show 3 of 25, 22 missing), and try the notice on a test bike.
- [x] **Bug fixed (2026-11-19):** `saveBikeModel` (`src/lib/bike-model-save.ts`) didn't write `type` to `bike_models`, for the bulk script and the Add Bike Model form alike. It now saves the type (only one of the app's bike types). The 50 pilot bikes already got their types by a direct database update. No other form field was being dropped: `bike_models` has no columns for e-bike, gear counts or tubeless.
- [x] **Bug fixed (2026-11-19): catalog saves merged different parts.** `saveBikeModel` looked up existing parts by a slug with no series, so e.g. a Shimano Tiagra front brake was linked to the Shimano 105 one (204 of 1,375 pilot links; already relinked in the database). Now:
  - It reuses a catalog part only when brand, slot, series and model all match exactly.
  - The fuzzy matcher (`matchCatalogParts`, also used on the import review screen) needs the same slot (front/rear only interchangeable for tires, rotors and brakes), refuses clashing series ("105" vs "Tiagra"; "Deore XT" vs "XT" is fine), and no longer treats sizes like "12-speed" or "29x2.5" as part codes.
  - New part slugs include the series. Older rows keep their old slugs.
  - Dry run against the catalog: pairs treated as the same part went from 626 to 268. Still matched on purpose: front/rear tires, brakes and rotors of the same model, and the same part code written differently (e.g. "SM-RT64" and "RT64").
  - Still fuzzy, worth a look: "DT Swiss R470" vs "R470 DB" rims, "RockShox Recon RL" vs "Recon Silver RL", "WTB STX i25" vs "ST i25".
- [ ] **Same kind of bug elsewhere:** replacing a part with typed-in details (the manual path of `addUserComponentAction` in `src/app/(app)/equipment/[id]/actions.ts`, and the `replace_component()` database function from migration 015) matches existing catalog parts by brand + series + model + system, ignoring the slot. A "Shimano 105" cassette with no model could be linked to a "Shimano 105" chain. The database function needs a migration.
- [ ] Grow the test set to 10–20 pages across brands (road, gravel, e-bike, kids); feed real corrections from `import_text_feedback`
- [ ] Crowd-sourcing quality: mark imported bikes/parts "unverified" until confirmed (ties to Phase 3 admin roles)

### Housekeeping
- [ ] Sage: in Google's consoles, delete the old Firebase project and revoke the Gemini API key (both unused now), and remove any FIREBASE_* or GEMINI_* variables from Netlify's environment settings.
- [ ] Shop app: the bike-fit and add-wheelset dialogs still write to customer bikes from the browser, which the database blocks. Move them to guarded server actions like the log entries.
- [x] Shop app address: use https://eqpmgrshop.netlify.app (2026-12-26). `shop.eqpmgr.com` was never set up and nothing in the code uses it; the Stripe portal returns shops to whichever address they came from. A branded address is optional, later.

### Next batch (agreed 2026-10-18)
- [x] Automatic Strava sync: webhooks + Strava gear matching (built 2026-10-18; switch on in Admin after deploy)
- [ ] Handle Strava ride edits/deletes (currently ignored once a ride is counted)
- [x] ~~Wear alert emails~~: built, then removed 2026-10-18. Sage doesn't want the app emailing people.
- [ ] Maybe: in-app "needs attention" list on the dashboard (no email)
- [ ] More data sources besides Strava (decision 2026-11-14). Strava's API terms limit sharing data, so the data product should rest on EQPMGR's own replacement and measurement data and on rides that didn't come through Strava.
  - [x] **Shipped 2026-11-14 (PR #17):** upload ride files (.FIT, .GPX, .TCX) on a bike's page, up to 50 at a time (migration 024 adds ride source `file`). Files are read on the server (`src/lib/ride-file.ts`, Garmin's official FIT library, pinned). Distance, riding time, climbing, start point and ride type come from the file. The same file can't count twice, and a ride already counted from Strava (or typed in by hand) at the same time with about the same distance is skipped, in every direction, so Strava sync also skips rides already uploaded. 100 file rides per rider per day. Migration 024 applied 2026-11-14. Tested locally the same day: a FIT ride counted with weather (wet), a GPX of an existing Strava ride skipped, the same file twice refused, and a running file refused. Test data removed.
  - [ ] Garmin Connect API: applied 2026-11-14, waiting for approval. Then automatic sync like Strava.
  - [ ] Wahoo API: Sage looking into it.
  - [ ] Ask Strava to raise the 999-athlete cap (see go-live checklist).
  - [ ] Lawyer: read Strava's current API agreement (data sharing, AI use) with the privacy review.
- [x] Database backups before real users: nightly encrypted dump via GitHub Actions (2026-10-26, see the go-live checklist)

### Website (eqpmgr.com, WordPress at Namecheap) ✅ live 2026-11-14
- [x] New home page (riders vs shops/bike fitters split, real app visuals) on theme Twenty Twenty-Five with a "Blank canvas" template; source in `marketing/website/` (kept out of git)
- [x] Terms moved to /terms/ (old /contact forwards there); Privacy policy published at /privacy/ (plain-language draft, **needs lawyer review**)
- [x] Forwarding links via the Redirection plugin (no visitor logging): /ride, /shop, /insurance (302, so they can be repointed)
- [x] Old "Get the App!" and "How to Use It" pages set to draft (restorable)
- [x] **Shipped 2026-11-14 (PR #17):** Oasis insurance form asks for date of birth (prefilled from the rider's profile, required, included in the lead email).
- [x] **Shipped 2026-11-14 (PR #17):** rider app is installable to the home screen (progressive web app). Real EQPMGR icons, manifest starting at the dashboard, a service worker that only adds an offline page (never caches data). Checked locally: worker activates, Chrome reports no install problems.
  - After shipping, test on a real iPhone and Android phone: Add to Home Screen, and **Strava connect from the installed app** (on iPhone the Strava login may open in Safari and return to the browser instead of the app).
- [x] **Shipped 2026-11-14 (PR #17).** After login, visitors return to the page they came for (e.g. /insurance from eqpmgr.com) instead of the dashboard; new sign-ups get it after confirming their email, in the same browser. Same-site paths only (`src/lib/return-path.ts`).
- [x] Rebuilt the three rack cards (2026-11-14): QR codes to eqpmgr.com/ride and /shop, those addresses printed under the QR, "bike fitters" wording. Ready to print.
- [x] Home page FAQ now links the privacy policy (eqpmgr.com/privacy) instead of "coming soon" (2026-11-14)
- [ ] Quickstart for new users (decision 2026-11-14): in-app checklists first, short quickstart pages on eqpmgr.com next, short looping clips last (once screens stop changing). Before writing guides, watch 2-3 people set up the app with no help.
  - [x] **Shipped 2026-11-18** (rider PR #18, shop PR #7): "Get set up" checklist on the rider dashboard (add a bike, connect Strava or upload a ride, add your weight, find a shop or bike fitter) and "Get ready for riders" on the shop dashboard (profile, billing terms + card, approval, first work order). Steps tick themselves from real data; hideable.
  - [ ] Quickstart pages on eqpmgr.com for riders and for shops/bike fitters
- [x] **Shipped 2026-11-18** (shop PR #7): email an EQPMGR inbox when a new shop finishes signing up, with its details and a link to Admin → Shop approvals (decision 2026-11-17: goes to shops@eqpmgr.com, EQPMGR's own inbox, like the insurance leads; never to shops or riders). One email per shop (migration 025, applied 2026-11-17). Tested locally 2026-11-17. **Before shipping, add to the shop site in Netlify:** `SHOP_ALERT_EMAIL` = shops@eqpmgr.com, plus `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS` (same values as the rider site). Without them no email is sent and signup still works.
- [ ] Style /terms/ and /privacy/ to match the home page; inner pages (how wear works, insurance, FAQ) later

### iPhone app (decision 2026-12-29)
- [ ] **Sage:** D-U-N-S number (applied 2026-12-29), then join the Apple Developer Program as EQPMGR Software Inc.
- [x] Delete account in Settings → Profile (built and tested locally 2026-12-29; Apple requires it)
- [x] "Continue with Google / Apple" buttons built 2026-12-29. Each stays hidden until its provider is switched on in Supabase.
  - [ ] **Sage:** set up Google sign-in (Google Cloud → Supabase), then test it on the live site and in the home-screen app
  - [ ] Apple sign-in: needs the Apple Developer Program. Its secret key must be renewed every 6 months.
- [ ] Privacy page: say accounts can be deleted in Settings, and mention Google/Apple sign-in; then bump `TERMS_VERSION`
- [ ] Install Xcode, build the wrapper, Apple Health import, TestFlight

### Phase 4: Later
- [x] **Bike transfer to a new owner** ✅ built 2026-12-12 (migration 029; see Decisions). Still open: a rider export (PDF or file) of a bike's full service record, for "portable".
- [ ] Billing ⏳ built 2026-10-25 (test mode, not shipped): migration 020 (tickets, promo credits, pause), shop Billing card + dashboard notices, Stripe card setup/portal/webhook, daily billing run, monthly invoices with Service Ticket line items, FIRST10, junk-ticket limits. Next: Stripe key → `scripts/stripe-setup.mts` → webhook endpoint → apply 020 → test with Stripe test cards → ship
  - [ ] **Sage:** put the Stripe secret key in the **shop** app's `.env.local` and the **eqpmgrshop** Netlify site (start with a test key, `sk_test_…`); turn on Stripe Tax and add the business address + GST/PST numbers once registered
  - [ ] **Sage + accountant:** GST registration (optional under C$30k revenue) and BC PST registration; whether to charge GST/HST before C$30k
  - [x] Guard shops from junk tickets: 1 open request per bike per shop, 5 per rider per day; `void_billing_ticket()` for admins (no admin screen yet)
  - [x] Tested live in Stripe test mode 2026-10-25: AI import, catalog-only save, Service Ticket on new work order, FIRST10, card setup, monthly invoice, decline → 5-day grace → pause (rider sees a friendly message) → pay → active
  - [x] Shipped 2026-11-03 in the go-live batch: billing idempotency fix and the import bike-type fix
  - [x] Shop app: removed the random "AI Priority" column and the dead Add/Cancel buttons on Work Orders (go-live batch, 2026-11-02)
  - [x] Shop app: Work Orders table now shows the new status right after "Update Status" (go-live batch)
  - [x] Shop app: bike fit never saved (shops can't write a rider's bike under RLS, and the error was silent) and saved fits never showed. Now saved through `saveBikeFitAction` (open work order required) (go-live batch)
  - [x] Shops without a working card are hidden from riders (decided 2026-10-25; migration 021)
- [ ] Shop ratings and reviews
- [ ] Rental tickets with waivers
- [ ] Affiliate part and tool links
- [ ] AI maintenance advisor
- [x] Rider app cleanup: Firebase packages, old docs, stray files (2026-10-17)
- [ ] Simplify equipment delete (the database already removes components automatically)

---

## Open questions

1. **Terms vs. data sales.** Section 8 of the alpha terms on eqpmgr.com says rider data is never sold and is used "strictly" to run the app. Selling manufacturer data, even anonymized, needs updated terms and explicit consent first. **Sage will have a lawyer review the terms before beta.** Nothing to sell yet.
2. ~~**Pricing.**~~ Decided 2026-10-25: C$2 per Service Ticket (see Decisions).
3. **Admin roles.** Which jobs does each admin type do? (A proposal is coming in Phase 3.)
4. ~~**Billable moment.**~~ Decided 2026-10-25: when the work order is created.
5. **Login emails landing in spam.** Sign-up confirmations and password resets go out through the Namecheap mailbox (SMTP set in Supabase → Authentication). The domain records (SPF, DKIM, DMARC) are in place, but Gmail still put a reset in spam on 2026-11-19. Options: a transactional email service built for this (Postmark, Resend or Amazon SES; free or a few dollars a month at our volume), plus a branded email template in Supabase. Sage to decide.

---

### Findings from live test sign-ups (2026-11-18)
Test account: the rider with the bike "Test Dew". Delete it when testing is done. (The Clydesdale & Oak test shop, its work order and login were deleted 2026-12-28.)
- [ ] **Ship** shop branch `fix/shop-onboarding` (tested locally 2026-11-18):
  - New shops skipped shop setup (no shop record, nothing to approve, no alert). Fixed.
  - The shop login handler ran twice per page load; the second run crashed and could leave pages stuck loading (and made a stale login look like "session expired"). Fixed, and hourly token refreshes no longer flash the loader.
  - Rental removed from shop setup and Settings.
- [x] Shop site `NEXT_PUBLIC_BASE_URL` pointed at the rider app, so shop confirmation links landed on a rider-app 404. Changed in Netlify 2026-11-18; **takes effect with the next shop build**.
- [x] Rider sign-up Terms checkbox (links to eqpmgr.com/terms and /privacy; records `terms_version`/`terms_accepted_at` in the user's metadata). Branch `feature/test-fixes`.
- [x] Add Bike: purchase date optional (today if blank); calendar header fixed in all date pickers. Branch `feature/test-fixes`.
- [x] Catalog types set 2026-11-18 (DEW-E E-Bike (Hybrid), Flyway Gravel/Cyclocross, Tarmac Road); Add Bike now asks for the type when a catalog entry has none. Still only 4 catalog bikes, and the Flyway entry has just 3 parts: grow the catalog (bulk import) before launch.
- [x] Tab title fixed (EQPMGR). Branch `feature/test-fixes`.
- [x] Metric by default; new riders no longer get their email as their name (older ones are treated as no name). Branch `feature/test-fixes`.
- [x] Forgot password + reset page in both apps (rider `feature/test-fixes`, shop `fix/shop-onboarding`). **Test the reset emails on the live sites right after shipping** (localhost isn't on Supabase's allowed list).
- [x] "bike fitter" wording; the request form shows "Not set" with a link to add a name.
- [x] Bike Fit card shows fit points, saddle height and reach on file.
- [x] Bike fit units (both apps, 2026-11-18): lengths always stored in mm; inches converted both ways; the unit chosen is remembered (`fit_data.units`); flipping mm/in converts the typed numbers. Stem, crank, bar extension and cleat stay mm. Tested rider → shop → rider.
- [ ] Bike fit form: "Aero Bar Setup" switch only shows a placeholder ("fields will go here"). Decide which aero measurements to capture (pad stack/reach, extension angle, pad width...).
- [ ] Watch with the next real shop: services ticked in shop setup saved only "repairs" in the test (probably the scripted click; Settings saves both correctly).
- Passed live/local 2026-11-18: rider sign-up + email, rider checklist, add bike, weight, shops list; shop setup (with the fix), new-shop alert to shops@, Admin approval, FIRST10, test card → billing Active, rider work order to the shop (free ticket), shop sees it, internal note, status change, bike fit saved by the shop and seen by the rider, Print Work Order, both checklists completing.

## Done log

| Date | What |
|---|---|
| 2026-12-08 | Part sizes, stage 1: new **Details** field on catalog parts (migration 026, pushed), shown on the part page in both apps (the shop's part page also now shows the size instead of "N/A"). Tires and rotors now follow one format: 142 catalog parts, 192 catalog-bike rows and 8 rider parts rewritten (e.g. "29x2.4in, EXO, TR" → size "29 x 2.4in", details "EXO, TR"); rotors carry their mount ("180mm, Centerlock"); 4 riders' notes from the size field kept in their notes. New saves follow the rules (code not pushed yet). Left for stage 2: 16 tires on bikes whose wheel size changes with frame size (Rocky Mountain Element/Instinct/Altitude, Marin Rift Zone 1). Found: the shop app's typecheck has 20 old errors (none new). |
| 2026-12-10 | Part sizes, stage 2: handlebars, stems, seatposts and cranksets follow one format ("780mm, 35mm clamp", "50mm, 31.8mm clamp", "31.6mm, 150mm travel", "170mm, 32T"), with the rest in Details. Catalog bikes now keep sizes by frame size (migration 027, pushed): 66 parts got a by-size list (e.g. Trek Checkpoint ALR 5 stem XS 70mm … XL 100mm). 230 catalog-bike rows, 140 catalog parts and 10 rider parts rewritten (SC's crank is now "170mm, 32T" for its XL frame); 15 messy Details texts fixed by hand. Adding a catalog bike now asks for the frame size from a list and gives each part that size's version; changing a bike's frame size later updates those parts. Left alone: 44 entries with no measurement ("7-degree", "forged alloy") or only a range ("80-110mm by size"). Code not pushed yet. |
| 2026-12-12 | Part sizes, stage 3 (the last stage): rims, hubs, forks, shocks, bottom brackets, brakes and levers, saddles, grips, bar tape, headsets, seatpost clamps, batteries, motors and chainrings follow one format each (e.g. hubs "15x110mm Boost, 6-bolt", forks "29in, 160mm, 44mm offset", brakes "Hydraulic, 4-piston"), with the rest in Details. Frames, chargers, displays, pedals, spokes, lights and other small parts have no size; their text moved to Details (e.g. SC's frame: "29in, 150mm travel, VPP"). 520 catalog parts, 729 catalog-bike rows and 24 rider parts rewritten (9 riders' old text kept in notes); backed up first. Left alone: 88 unclear entries (e.g. "cartridge" bottom brackets, saddles listed "155/143mm", forks and rims that list values per wheel or frame size) and 86 catalog-bike rows whose no-size text differs from their shared catalog part. Code not pushed yet. |
| 2026-12-20 | Paste a link to build a bike (pushed 2026-12-26): riders paste the link to their bike's page on the maker's site and EQPMGR reads the parts list, with the old paste box as the backup. Same AI cost and limits as before. Tested live on 13 brands, one or two current bikes each: all were readable. Full imports of a Norco, a Rocky Mountain and a Santa Cruz found 27, 23 and 26 parts. Pages that can't be read (some older Trek pages) ask for the text instead and show on Admin → Problems. |
| 2026-12-12 | Admin clean-up: removed tools that were broken or unused. Database Seeders (would have added blank brandless parts to the catalog; 16 more seeder files were never used), Database Cleanup (embeddings from an old search feature; none left), Data Quality Tools (its "Ignore" saved to a table that doesn't exist, and "Merge" followed the old Firebase layout and would have deleted catalog parts), Add Service Provider (shops added there never showed to riders, who only see approved shops with a card; shops sign up in the shop app), the empty /debug page and the unused master-component-sync route. Admin now shows only working tools. Code not pushed yet. Next: a problem log so we see the errors riders hit; then test whether "paste a link" imports can read brand sites (about $0.004 per import). |
| 2026-12-12 | Problem log: the app now records the problems riders hit, even when they don't tell us: page crashes (riders now see a friendly "Something went wrong" page with Try again instead of a blank screen), script errors, and every red error message. Admin → Problems groups them by message, with how many riders were affected and on which pages, plus bike imports that found fewer than 5 parts. New table app_problems (migration 028, pushed; server only, kept 90 days, nothing riders typed). Reports are capped so a bot can't flood it. Tested end to end; test rows removed. Shop app not hooked up yet. Code not pushed yet. |
| 2026-12-12 | Red error messages cleaned up (77 in the app; 52 still red). Rider hints (pick a bike, missing field, location or camera blocked, enter a measurement) are now normal messages, so they don't look like breakages or fill Admin → Problems. Raw technical text ("fetch failed", database errors, Next's hidden-server-error text) is turned into plain words, while the original goes to the problem log. Ten bare "Error" titles now say what failed. Eight different "not signed in" messages are now one, with a Sign in button. Wrong password and similar sign-in mistakes get plain words and aren't logged. Admin-only messages left as they are. Code not pushed yet. |
| 2026-12-12 | Duplicate bikes: as a rider types a brand, model and year (Add Bike Model form, or the import page before the AI is used), a box says if the bike is already in the catalog, with an "Add it to my garage" button that opens Add Bike with that bike picked. Close names are shown too ("Is your bike one of these?"), across case, spacing, extra words and other years. Fixed a bug: saving an exact duplicate used to fail only after writing new catalog parts, which would have left them on no bike. Now it's refused before anything is written (checked: none had been left behind). Code not pushed yet. |
| 2026-12-12 | Bike transfer to a new owner (the rider card's promise). Bike page → transfer button (two arrows) makes a one-time code and link; the buyer enters it on /transfer (also linked from Add Bike), sees the bike, and accepts. One database step moves everything, all or nothing (migration 029, pushed). Shops that worked on the bike stop seeing it once it's sold; the shop app now shows a calm "Bike no longer on file" note on those old jobs. Codes are stored scrambled, work once, last 7 days, and 10 wrong tries an hour lock an account out of guessing. Tested end to end with the test rider and test shop (17 checks); test data removed. Code not pushed yet. |
| 2026-11-20 | Importer accuracy (not shipped yet): new local test of the AI importer on the 51 hand-checked pilot bikes. Fixed: whole imports failing when the AI used an unknown part name (fell back to the basic parser), front shifters added to 1x bikes, rotors left out when listed inside the brake line, unbranded house parts with no brand, bar tape filed as grips, odd part names. Results: missing parts 22 → about 7, wrong brands 21 → about 3, made-up front shifters 6 → 0, parser fallbacks 1 → 0. The original 2-bike test still scores 100%. Test runs cost about $0.55 in total. |
| 2026-11-20 | Older-years catalog, batch 1: 22 bikes saved (15 Giant 2020–2024 from Giant's year pages; 7 Trek 2020 from Trek's archive or the Internet Archive). Each checked against its page; 6 fixes, mostly maker typos. AI cost about $0.08. Trek's archive pages often have no parts list, and the Internet Archive copies can be from a later year, so 7 Trek bikes (FX 2/3, Checkpoint ALR 5, Domane AL 2, Dual Sport 2, Fuel EX 8) were left out. Seen: the importer gave Marlin 5's Bontrager bar, stem and seatpost the brand Trek. |
| 2026-11-20 | (not shipped yet) Parts now show brand + series + model ("RockShox Lyrik Base", "Shimano Deore M6200") with the size underneath, instead of brand + model only; the catalog already had the detail. Login no longer needs two tries: it waits for the profile to load before going to the dashboard. Part matching now treats "+" as part of a name (Deluxe Select+ is not Deluxe Select). The existing shared "RockShox Deluxe Select" catalog part may hold some Select+ shocks. |
| 2026-11-20 | Catalog cleanup applied (live data): every frame is now brand + family + material ("Giant Stance 29 ALUXX", "Santa Cruz Hightower Carbon C"), shared by build levels of one family; 19 Giant bikes no longer share one blank "Giant" frame. 13 duplicate parts merged (e.g. Deore M6200 with and without the series), 4 shocks fixed to Deluxe Select+, 103 unused parts deleted (1304 → 1266). Riders' wear kept. Backup JSON in scripts/catalog-import/pages/ (local). The importer names frames the same way from now on (scripts/catalog-import/cleanup.mts, frames.tsv). Still to do: fill missing series from Shimano/SRAM part codes, and the front/rear split of identical parts. |
| 2026-11-21 | eqpmgr.com home page: new "Why EQPMGR" section under the top, with Sage's paragraph (pros have an equipment manager; EQPMGR gives the rest of us one) and a triathlon photo (Media Library). Story background: the idea started in a snowboard repair shop (tracking hours and conditions to time waxing and edge work), then moved to cycling. A BMX photo may be added later. |
| 2026-12-05 | Website: story now says "when their parts are worn out". Cassettes (live data): every catalog cassette's size is now just its speed count (7-13), with the gear range moved into the model name; 10 catalog bikes moved to the cassette their page actually lists (e.g. 10-speed bikes had been on a 9-speed one), 5 new cassette parts; CAAD14 3 and Process 134 had a crankset / shifter in the cassette slot, fixed. New saves follow the rule (code not pushed yet). Also fixed: 20 more catalog-bike parts linked to the wrong kind of part (all from the Nov 19 batch; e.g. Brake Levers on a front brake, Chain on a derailleur), using the hand-checked spec files (scripts/catalog-import/fix-wrong-slots.mts); 12 new parts. Then the same rule for chains, rear derailleurs and rear shifters (scripts/catalog-import/fix-drivetrain-speeds.mts): 110 catalog parts now say just their speed (words like T-Type, Shadow+, long cage moved into the model, other notes dropped); 10 catalog bikes moved to the part of the right speed, 8 new parts (e.g. the 2021 Talon 1 is 10-speed but had a 12-speed Deore derailleur and shifter); Linkglide LG500 and KMC Z7 chains fit several speeds, so they carry none; 2 riders' notes from the size field kept in the part's notes. Still open: free-text size on most other part types; duplicate cassettes. |
| 2026-11-19 | Live test: rider password reset email sent and arrived, but landed in Gmail spam. eqpmgr.com has SPF, DKIM and DMARC (p=none) records; mail goes out through the Namecheap shared mail server. Shop reset not tried yet. |
| 2026-11-19 | Shipped one combined rider release: test-findings fixes, password reset, Terms at sign-up, bike fit inches, incomplete-bike notice + Admin → Incomplete bikes (PR #19), catalog-save fixes (PR #20), and clearer Add Bike screens. Why the Add Bike fix: the one rider-built catalog bike (Salsa Flyway) was typed in by hand and saved with only the Frameset section filled in (3 parts). Now "Paste the spec list" is the main button with step-by-step instructions, the form shows "3 of 4 filled in" on each section, asks "Save anyway?" under 8 parts, and opens the new bike after saving. |
| 2026-11-19 | Catalog pilot: 50 popular 2025–2027 bikes (13 brands, road/gravel/MTB/hybrid/e-bike) read from makers' spec pages, AI-extracted, hand-checked and saved to the shared catalog (4 → 54 bikes). AI cost about $0.17 in total. A second check (every part against its page, a live re-read of 7 maker pages, the database against the checked files) found 204 parts merged into the wrong catalog part by the save code. They were relinked and re-checked: 0 wrong. Salsa Flyway entry filled in (3 → 25 parts). |
| 2026-11-19 | Fix: catalog bikes saved by the Add Bike Model form or the bulk script now keep their bike type, and are no longer linked to a different part that only shares the brand and slot. |
| 2026-11-18 | Shipped rider PR #18 and shop PR #7: getting-started checklists in both apps, new-shop alert to shops@ (migration 025). Supabase redirect URLs fixed for shop sign-ups. |
| 2026-11-14 | Shipped PR #17 (rider app): ride-file upload (.FIT/.GPX/.TCX, migration 024), installable home-screen app, insurance date of birth, return to the page you came for after login. Still to do: try Add to Home Screen and Strava connect on a real iPhone and Android phone. |
| 2026-11-12 | Shipped: Oasis form fixes, Acci7 removed (one insurance form covers bike and accident), shop work order panel (Print, Update Status, internal notes, migration 023). Live-tested notes and status; Print not yet clicked. |
| 2026-11-03 | **Go-live batch shipped:** migrations 021 + 022 applied; rider PR #15 and shop PR #5 merged and live (shop approvals, hide shops without a card, billing terms, invoice fix, insurance leads, nightly backup, import bike-type fix, shop work-order + bike fit fixes). First rider build failed Netlify secret scanning (sending address in ROADMAP); fixed. |
| 2026-10-18 | Automatic Strava sync (webhooks, bike matching) and a Strava token-save fix (migration 018). Email alerts removed by decision. |
| 2026-10-18 | Learning from real data: adjusted km, blended per-model lifespans, chain stretch measurements, field-data reports (migration 017). Fixed an admin data leak. |
| 2026-10-18 | Ride-based wear: researched baselines, rides table, weather-based wet multiplier for Strava and manual rides (migration 016) |
| 2026-10-17 | Removed every Firebase/Google/Gemini/Genkit dependency, config file and doc from both apps (about 40k lines). Only robots.txt crawler rules mention Google. |
| 2026-10-17 | Phase 2 shipped: work orders connect riders and shops, shared replace routine records field data (migration 015) |
| 2026-10-17 | Shop app's first Git-based production deploy (it had been deployed by drag-and-drop before). Fixed the build-skip rule for sites without a previous build. |
| 2026-10-17 | Phase 1 done: shop billing and part-replacement lockdown, stats made server-only, builds skipped automatically for docs/migration-only changes |
| 2026-10-17 | Reviewed the shop app: found unprotected billing and part-replacement endpoints, and a broken work-order handoff (0 work orders ever) |
| 2026-10-16 | Merged the owner columns; applied migration 013 to production |
| 2026-10-16 | Locked down every rider-app server action; moved Add Bike Model out of /admin |
| 2026-10-15 | Committed backlog work, protected the admin API routes, added CLAUDE.md |
