-- Parts that change with frame size (ROADMAP decision 2026-12-05, stage 2).
-- A catalog bike's crank, bar, stem or seatpost can differ by frame size
-- ("170mm on S, 172.5mm on M"). That mapping belongs to the bike, not to the
-- shared catalog part (the same crankset is used by many bikes), so it lives
-- on the catalog bike's row: { "S": "170mm, 32T", "M": "172.5mm, 32T", ... }.
-- When a rider adds the bike and picks a frame size, their part gets that size.
-- Read-only for riders and shops like the rest of bike_model_components.
alter table bike_model_components add column if not exists size_variants jsonb;
