-- Problem log: crashes, script errors and the red error messages riders see,
-- recorded by the app itself so we learn what's broken even when nobody tells
-- us (POST /api/problems; Admin → Problems). No personal details beyond which
-- account hit it; rows older than 90 days are deleted when the admin page loads.
-- Only the service role reads or writes it. The shop app shares this database
-- and can log here later with app = 'shop'.
create table if not exists app_problems (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid references app_users(id) on delete set null,
  app text not null default 'rider' check (app in ('rider', 'shop')),
  kind text not null check (kind in ('crash', 'script_error', 'error_message')),
  message text not null,
  page text,
  detail text,
  browser text
);
create index if not exists app_problems_created_idx on app_problems (created_at desc);
create index if not exists app_problems_user_idx on app_problems (user_id, created_at desc);

alter table app_problems enable row level security;
revoke all on app_problems from anon, authenticated;
