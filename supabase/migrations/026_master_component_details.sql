-- What "size" means on each part type (ROADMAP decision 2026-12-05): size holds
-- only the fitting measurement; everything else a spec page says about a part
-- (casing, TPI, pad compound, rails, damper...) goes here. Shown on the part
-- page in both apps. Catalog parts are a shared, read-only catalog for riders
-- and shops, so the existing master_components policies cover this column.
alter table master_components add column if not exists details text;
