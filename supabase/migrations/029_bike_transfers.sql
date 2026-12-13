-- Bike transfer to a new owner (promised on the rider card: "Fully portable and
-- transferable service record for your bike").
--
-- The seller makes a one-time code on the bike page; the buyer enters it at
-- /transfer and accepts. transfer_bike() then moves the bike in one transaction.
--
-- What moves with the bike: its parts (with their wear), the maintenance log,
-- part replacement history, chain-stretch readings, total distance and hours.
-- What stays with the seller: their rides, their work orders (which hold their
-- name and contact details), and their bike fit (it's their body, not the bike's).
-- Reset for the buyer: Strava bike link, purchase price; purchase date = today,
-- condition = used; links to the seller's other gear.
--
-- Shops: a shop used to see a bike forever once it had a work order for it.
-- Now it sees the bike only while the rider who booked that work order still
-- owns it (wo.user_id = equipment.user_id), so after a sale the old shops no
-- longer see the new owner's bike. Their work orders keep the bike's name,
-- brand and model (copied onto the work order when it was made).
--
-- Both tables are service role only: the apps' server code reads and writes them.

create table if not exists bike_transfers (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references equipment(id) on delete cascade,
  from_user_id uuid not null references app_users(id) on delete cascade,
  code_hash text not null unique,          -- sha-256 of the code; the code itself is never stored
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  cancelled_at timestamptz,
  accepted_at timestamptz,
  to_user_id uuid references app_users(id) on delete set null
);
-- At most one open code per bike.
create unique index if not exists bike_transfers_one_open
  on bike_transfers (equipment_id) where cancelled_at is null and accepted_at is null;

-- Code lookups, so codes can't be guessed: the app allows a few failed tries per account per hour.
create table if not exists bike_transfer_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users(id) on delete cascade,
  ok boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists bike_transfer_attempts_user_idx on bike_transfer_attempts (user_id, created_at desc);

alter table bike_transfers enable row level security;
alter table bike_transfer_attempts enable row level security;
revoke all on bike_transfers from anon, authenticated;
revoke all on bike_transfer_attempts from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Move the bike. All or nothing.
-- ---------------------------------------------------------------------------
create or replace function public.transfer_bike(p_transfer_id uuid, p_to_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_t bike_transfers%rowtype;
  v_owner uuid;
  v_open int;
begin
  select * into v_t from bike_transfers where id = p_transfer_id for update;
  if not found then raise exception 'TRANSFER_NOT_FOUND'; end if;
  if v_t.accepted_at is not null then raise exception 'TRANSFER_USED'; end if;
  if v_t.cancelled_at is not null then raise exception 'TRANSFER_CANCELLED'; end if;
  if v_t.expires_at < now() then raise exception 'TRANSFER_EXPIRED'; end if;
  if v_t.from_user_id = p_to_user_id then raise exception 'TRANSFER_SELF'; end if;
  if not exists (select 1 from app_users where id = p_to_user_id) then raise exception 'TRANSFER_NO_BUYER'; end if;

  select user_id into v_owner from equipment where id = v_t.equipment_id for update;
  if v_owner is null or v_owner <> v_t.from_user_id then raise exception 'TRANSFER_NOT_OWNER'; end if;

  select count(*) into v_open from work_orders
   where equipment_id = v_t.equipment_id
     and coalesce(status, '') not in ('Completed', 'Cancelled', 'cancelled');
  if v_open > 0 then raise exception 'TRANSFER_OPEN_WORK_ORDER'; end if;

  update equipment set
    user_id = p_to_user_id,
    strava_gear_id = null,
    strava_gear_name = null,
    fit_data = null,
    associated_equipment_ids = null,
    purchase_price = null,
    purchase_date = current_date,
    purchase_condition = 'used',
    updated_at = now()
  where id = v_t.equipment_id;

  update components set user_id = p_to_user_id where equipment_id = v_t.equipment_id;

  update bike_transfers set accepted_at = now(), to_user_id = p_to_user_id where id = p_transfer_id;
  return v_t.equipment_id;
end;
$$;

revoke all on function public.transfer_bike(uuid, uuid) from public, anon, authenticated;
grant execute on function public.transfer_bike(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Shops see a bike only while the rider who booked the work order owns it.
-- (Replaces the migration 015 / 017 shop policies.)
-- ---------------------------------------------------------------------------
drop policy if exists equipment_select_shop on equipment;
create policy equipment_select_shop on equipment
  for select using (exists (
    select 1 from work_orders wo
    where wo.equipment_id = equipment.id
      and wo.service_provider_auth_uid = auth.uid()
      and wo.user_id = equipment.user_id
  ));

drop policy if exists components_select_shop on components;
create policy components_select_shop on components
  for select using (exists (
    select 1 from work_orders wo
    join equipment e on e.id = wo.equipment_id
    where wo.equipment_id = components.equipment_id
      and wo.service_provider_auth_uid = auth.uid()
      and wo.user_id = e.user_id
  ));

drop policy if exists component_replacement_events_select_shop on component_replacement_events;
create policy component_replacement_events_select_shop on component_replacement_events
  for select using (exists (
    select 1 from work_orders wo
    join equipment e on e.id = wo.equipment_id
    where wo.equipment_id = component_replacement_events.equipment_id
      and wo.service_provider_auth_uid = auth.uid()
      and wo.user_id = e.user_id
  ));

drop policy if exists component_measurements_select_shop on component_measurements;
create policy component_measurements_select_shop on component_measurements
  for select using (exists (
    select 1 from work_orders wo
    join equipment e on e.id = wo.equipment_id
    where wo.equipment_id = component_measurements.equipment_id
      and wo.service_provider_auth_uid = auth.uid()
      and wo.user_id = e.user_id
  ));
