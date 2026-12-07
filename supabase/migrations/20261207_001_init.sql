-- HHKcar v1.0.0 (2026-12-07) – adatbázis-séma
-- Külön séma: hhkcar. Az API a Supabase edge function (hhkcar-api), közvetlen Postgres-kapcsolaton át éri el;
-- a séma NINCS kitéve a PostgREST felé, anon/authenticated szerepkörnek nincs joga.
create schema if not exists hhkcar;
revoke all on schema hhkcar from public, anon, authenticated;

create table if not exists hhkcar.users (
  id uuid primary key default gen_random_uuid(),
  login_id text not null unique,                 -- kisbetűs e-mail, vagy 'master' / 'diszpecser'
  role text not null check (role in ('master','dispatcher','user')),
  email text, name text, rank text, org_unit text, phone text,
  pass_hash text not null, pass_salt text not null, pass_iter int not null default 120000,
  active boolean not null default true,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  last_login timestamptz,
  pass_changed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by text
);

create sequence if not exists hhkcar.request_seq;

create table if not exists hhkcar.requests (
  id uuid primary key default gen_random_uuid(),
  req_no text not null unique,
  user_id uuid references hhkcar.users(id),
  status text not null default 'submitted'
    check (status in ('submitted','confirm_pending','confirmed','deleted')),
  task_type text not null,
  task_type_other text,
  task_code text,
  contact_name text not null,
  contact_rank text,
  contact_email text not null,
  org_unit text not null,
  pickup_place text not null,
  pickup_at timestamptz,
  route text,
  route_points jsonb not null default '[]'::jsonb,
  use_start timestamptz not null,
  use_end timestamptz not null,
  passengers int not null default 0,
  vehicle_type text not null,
  vehicle_count int not null default 1,
  equipment jsonb not null default '[]'::jsonb,
  note text,
  phone text,
  copy_sent boolean not null default false,
  confirm_requested_at timestamptz,
  confirm_nonce text,
  responded_at timestamptz,
  responded_via text,
  deleted_at timestamptz,
  deleted_by text,
  deleted_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists requests_use_start_idx on hhkcar.requests (use_start);
create index if not exists requests_status_idx on hhkcar.requests (status);
create index if not exists requests_user_idx on hhkcar.requests (user_id);

-- Napló: csak beszúrható. Módosítás / törlés / truncate triggerrel tiltott (mindenkinek, a masternek is).
create table if not exists hhkcar.audit_log (
  id bigserial primary key,
  ts timestamptz not null default now(),
  actor_id uuid,
  actor text not null,
  role text,
  action text not null,
  target_type text,
  target_id text,
  summary text,
  details jsonb not null default '{}'::jsonb,
  ip text
);
create index if not exists audit_ts_idx on hhkcar.audit_log (ts desc);

create table if not exists hhkcar.mail_log (
  id bigserial primary key,
  ts timestamptz not null default now(),
  kind text not null,
  to_addr text not null,
  subject text not null,
  status text not null,              -- sent | failed | not_configured
  error text
);

create or replace function hhkcar.forbid_change() returns trigger
language plpgsql as $$
begin
  raise exception 'A napló és a levélnapló nem módosítható és nem törölhető (%).', tg_op;
end $$;

drop trigger if exists audit_no_update_delete on hhkcar.audit_log;
create trigger audit_no_update_delete before update or delete on hhkcar.audit_log
  for each row execute function hhkcar.forbid_change();
drop trigger if exists audit_no_truncate on hhkcar.audit_log;
create trigger audit_no_truncate before truncate on hhkcar.audit_log
  for each statement execute function hhkcar.forbid_change();
drop trigger if exists mail_no_update_delete on hhkcar.mail_log;
create trigger mail_no_update_delete before update or delete on hhkcar.mail_log
  for each row execute function hhkcar.forbid_change();

alter table hhkcar.users enable row level security;
alter table hhkcar.requests enable row level security;
alter table hhkcar.audit_log enable row level security;
alter table hhkcar.mail_log enable row level security;
