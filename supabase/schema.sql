-- ============================================================================
-- Reprography Center Record App : Supabase schema
-- Federal College of Education, Iwo
--
-- Run this whole file once in Supabase > SQL Editor > New query > Run.
-- It is safe to re-run (it will NOT reset PINs or delete records).
--
-- Security model
--   * All tables have Row Level Security ON and NO policies, so the public
--     "anon" key cannot read or write any table directly.
--   * The app only talks to the functions below (rpc). Each one checks a
--     session token that is issued after a correct PIN.
--   * PINs are stored as bcrypt hashes. They are never in the front-end code
--     or in the GitHub repository. Default PIN for both is 0000 and must be
--     changed on first use.
--   * 5 wrong attempts lock that PIN pad for 5 minutes (enforced here).
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- tables ---
create table if not exists public.settings (
  id                  int primary key default 1 check (id = 1),
  print_bundle_price  numeric not null default 150,
  print_single_price  numeric not null default 100,
  copy_bundle_price   numeric not null default 100,
  copy_single_price   numeric not null default 50,
  staff_pin_hash      text not null,
  admin_pin_hash      text not null,
  staff_pin_changed   boolean not null default false,
  admin_pin_changed   boolean not null default false,
  staff_failed        int not null default 0,
  staff_locked_until  timestamptz,
  admin_failed        int not null default 0,
  admin_locked_until  timestamptz,
  updated_at          timestamptz not null default now()
);

create table if not exists public.entries (
  id                uuid primary key default gen_random_uuid(),
  type              text not null check (type in ('print', 'photocopy')),
  quantity          int  not null check (quantity > 0),
  calculated_price  numeric not null check (calculated_price >= 0),
  final_price       numeric not null check (final_price >= 0),
  adjusted          boolean not null default false,
  waste_sheets      int not null default 0 check (waste_sheets >= 0),
  payment_mode      text not null default 'cash' check (payment_mode in ('cash', 'transfer')),
  note              text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  edited            boolean not null default false
);
-- Upgrade for databases created before payment mode existed (old rows count as cash).
alter table public.entries add column if not exists payment_mode text not null default 'cash';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'entries_payment_mode_check') then
    alter table public.entries add constraint entries_payment_mode_check check (payment_mode in ('cash', 'transfer'));
  end if;
end $$;

create index if not exists entries_created_idx on public.entries (created_at);
create index if not exists entries_type_idx on public.entries (type, created_at);

create table if not exists public.audit_log (
  id          uuid primary key default gen_random_uuid(),
  entry_id    uuid,
  action      text not null,   -- edit | delete | create_batch | pin_reset | admin_pin_change | rates_change | restore
  before      jsonb,
  after       jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists audit_created_idx on public.audit_log (created_at desc);

create table if not exists public.sessions (
  token       text primary key,
  role        text not null check (role in ('staff', 'admin')),
  expires_at  timestamptz not null
);

-- Daily automatic backup snapshots (filled by the app on first login each day).
create table if not exists public.backups (
  id          uuid primary key default gen_random_uuid(),
  backup_day  date not null unique,
  entry_count int not null,
  data        jsonb not null,
  created_at  timestamptz not null default now()
);

-- Named staff. Each person has their own PIN (unique among active staff) so the app
-- knows who is logging in. Added by the admin in the Admin area.
create table if not exists public.staff (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(trim(name)) between 1 and 40),
  pin_hash     text not null,
  pin_changed  boolean not null default false,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

alter table public.sessions add column if not exists staff_id   uuid;
alter table public.sessions add column if not exists staff_name text;
-- Who logged each entry. The name is copied onto the entry so old records keep it
-- even if the person is renamed or removed later.
alter table public.entries  add column if not exists staff_id   uuid;
alter table public.entries  add column if not exists staff_name text;

alter table public.settings  enable row level security;
alter table public.entries   enable row level security;
alter table public.audit_log enable row level security;
alter table public.sessions  enable row level security;
alter table public.backups   enable row level security;
alter table public.staff     enable row level security;
-- (no policies on purpose: direct access is denied for anon / authenticated)
revoke all on public.settings, public.entries, public.audit_log, public.sessions, public.backups, public.staff from anon, authenticated;

-- ----------------------------------- expenses, handover (clear balance) ------
-- Handover: when the money for a period is handed over, every entry and expense of those
-- days is stamped with the handover's id. Nothing is deleted, so reports still show
-- everything; only the "available balance" is cleared. Undoing a handover (admin) stamps
-- them free again.
create table if not exists public.handovers (
  id             uuid primary key default gen_random_uuid(),
  from_date      date not null,
  to_date        date not null,
  collected      numeric not null,
  expenses       numeric not null,
  amount         numeric not null,            -- collected minus expenses = money handed over
  cash           numeric not null default 0,  -- net cash handed over
  transfer       numeric not null default 0,  -- net transfer handed over
  entry_count    int not null default 0,
  expense_count  int not null default 0,
  note           text,
  staff_name     text,
  created_at     timestamptz not null default now()
);

create table if not exists public.expenses (
  id            uuid primary key default gen_random_uuid(),
  amount        numeric not null check (amount > 0),
  description   text not null check (char_length(trim(description)) between 1 and 200),
  paid_from     text not null default 'cash' check (paid_from in ('cash', 'transfer')),
  expense_date  date not null default ((now() at time zone 'Africa/Lagos')::date),
  staff_id      uuid,
  staff_name    text,
  handover_id   uuid references public.handovers (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists expenses_date_idx on public.expenses (expense_date);

alter table public.entries add column if not exists handover_id uuid references public.handovers (id) on delete set null;
create index if not exists entries_open_idx on public.entries (created_at) where handover_id is null;

-- Pending jobs: paid in advance, job not done yet. The money is held here, OUTSIDE the entries
-- table, so it never counts in balances, summaries or reports until the job is marked done.
create table if not exists public.pending_jobs (
  id             uuid primary key default gen_random_uuid(),
  customer_name  text not null check (char_length(trim(customer_name)) between 1 and 60),
  print_qty      int not null default 0 check (print_qty >= 0),
  print_price    numeric not null default 0 check (print_price >= 0),
  copy_qty       int not null default 0 check (copy_qty >= 0),
  copy_price     numeric not null default 0 check (copy_price >= 0),
  payment_mode   text not null default 'cash' check (payment_mode in ('cash', 'transfer')),
  note           text,
  status         text not null default 'pending' check (status in ('pending', 'done', 'cancelled')),
  received_at    timestamptz not null default now(),
  received_by    text,
  completed_at   timestamptz,
  completed_by   text,
  cancelled_at   timestamptz,
  cancelled_by   text,
  cancel_reason  text,
  entry_ids      uuid[] not null default '{}',
  check (print_qty + copy_qty > 0),
  check ((print_qty > 0) = (print_price > 0) and (copy_qty > 0) = (copy_price > 0))
);
create index if not exists pending_status_idx on public.pending_jobs (status, received_at);
alter table public.pending_jobs enable row level security;
revoke all on public.pending_jobs from anon, authenticated;

alter table public.handovers enable row level security;
alter table public.expenses  enable row level security;
revoke all on public.handovers, public.expenses from anon, authenticated;

-- Seed the single settings row with default PIN 0000 for staff and admin.
insert into public.settings (id, staff_pin_hash, admin_pin_hash)
values (1,
        extensions.crypt('0000', extensions.gen_salt('bf')),
        extensions.crypt('0000', extensions.gen_salt('bf')))
on conflict (id) do nothing;

-- One-time carry-over: the old single shared staff PIN becomes a staff member called "Staff".
insert into public.staff (name, pin_hash, pin_changed)
select 'Staff', s.staff_pin_hash, s.staff_pin_changed
  from public.settings s
 where s.id = 1 and not exists (select 1 from public.staff);


-- --------------------------------------------------------------- helpers ---
create or replace function public._require_session(p_token text, p_role text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare r text;
begin
  select role into r from sessions where token = p_token and expires_at > now();
  if r is null then
    raise exception 'SESSION_EXPIRED';
  end if;
  if p_role = 'admin' and r <> 'admin' then
    raise exception 'ADMIN_ONLY';
  end if;
end $$;

-- ----------------------------------------------------------------- login ---
-- Returns: ok, token, must_change, staff_name, locked_seconds, attempts_left
-- Staff are recognised by their own 4-digit PIN. Wrong tries are counted for the whole
-- staff pad (we cannot know who was trying), 5 wrong tries lock it for 5 minutes.
drop function if exists public.login(text, text);
create or replace function public.login(p_role text, p_pin text)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  s settings%rowtype; st staff%rowtype;
  v_hash text; v_failed int; v_locked timestamptz; v_changed boolean;
  v_token text; v_ok boolean := false;
begin
  if p_role not in ('staff', 'admin') then raise exception 'BAD_ROLE'; end if;
  select * into s from settings where id = 1;

  if p_role = 'staff' then
    v_failed := s.staff_failed; v_locked := s.staff_locked_until;
  else
    v_hash := s.admin_pin_hash; v_failed := s.admin_failed; v_locked := s.admin_locked_until; v_changed := s.admin_pin_changed;
  end if;

  if v_locked is not null and v_locked > now() then
    return jsonb_build_object('ok', false, 'locked_seconds', ceil(extract(epoch from (v_locked - now())))::int);
  end if;

  if p_role = 'staff' then
    select * into st from staff where active and extensions.crypt(p_pin, pin_hash) = pin_hash limit 1;
    v_ok := found;
    v_changed := st.pin_changed;
  else
    v_ok := extensions.crypt(p_pin, v_hash) = v_hash;
  end if;

  if v_ok then
    if p_role = 'staff' then
      update settings set staff_failed = 0, staff_locked_until = null where id = 1;
    else
      update settings set admin_failed = 0, admin_locked_until = null where id = 1;
    end if;
    delete from sessions where expires_at < now();
    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    insert into sessions (token, role, expires_at, staff_id, staff_name)
      values (v_token, p_role, now() + case when p_role = 'admin' then interval '30 minutes' else interval '12 hours' end,
              case when p_role = 'staff' then st.id end, case when p_role = 'staff' then st.name end);
    return jsonb_build_object('ok', true, 'token', v_token, 'must_change', not v_changed,
                              'staff_name', case when p_role = 'staff' then st.name end);
  end if;

  v_failed := v_failed + 1;
  if v_failed >= 5 then
    if p_role = 'staff' then
      update settings set staff_failed = 0, staff_locked_until = now() + interval '5 minutes' where id = 1;
    else
      update settings set admin_failed = 0, admin_locked_until = now() + interval '5 minutes' where id = 1;
    end if;
    return jsonb_build_object('ok', false, 'locked_seconds', 300);
  end if;
  if p_role = 'staff' then
    update settings set staff_failed = v_failed where id = 1;
  else
    update settings set admin_failed = v_failed where id = 1;
  end if;
  return jsonb_build_object('ok', false, 'attempts_left', 5 - v_failed);
end $$;

create or replace function public.logout(p_token text)
returns void language sql security definer set search_path = public as $$
  delete from sessions where token = p_token;
$$;

-- Forced first-time change (also used for normal "change PIN").
-- Needs the current session. Refuses 0000, non 4-digit values and, for staff, a PIN
-- another active staff member already uses (the PIN is what identifies the person).
create or replace function public.change_own_pin(p_token text, p_new_pin text)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare r text; v_staff uuid;
begin
  select role, staff_id into r, v_staff from sessions where token = p_token and expires_at > now();
  if r is null then raise exception 'SESSION_EXPIRED'; end if;
  if p_new_pin !~ '^[0-9]{4}$' then raise exception 'PIN_FORMAT'; end if;
  if p_new_pin = '0000' then raise exception 'PIN_DEFAULT'; end if;
  if r = 'staff' then
    if exists (select 1 from staff where active and id <> v_staff and extensions.crypt(p_new_pin, pin_hash) = pin_hash) then
      raise exception 'PIN_TAKEN';
    end if;
    update staff set pin_hash = extensions.crypt(p_new_pin, extensions.gen_salt('bf')), pin_changed = true where id = v_staff;
  else
    update settings set admin_pin_hash = extensions.crypt(p_new_pin, extensions.gen_salt('bf')),
                        admin_pin_changed = true, updated_at = now() where id = 1;
    insert into audit_log (action, after) values ('admin_pin_change', jsonb_build_object('by', 'admin'));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------- settings ----
create or replace function public.get_rates()
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'print_bundle_price', print_bundle_price, 'print_single_price', print_single_price,
    'copy_bundle_price',  copy_bundle_price,  'copy_single_price',  copy_single_price)
  from settings where id = 1;
$$;

-- Admin PIN is re-checked on every rate change (PIN required by the brief).
create or replace function public.set_rates(
  p_token text, p_admin_pin text,
  p_print_bundle numeric, p_print_single numeric, p_copy_bundle numeric, p_copy_single numeric)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare s settings%rowtype; old_r jsonb;
begin
  perform _require_session(p_token, 'staff');
  select * into s from settings where id = 1;
  if s.admin_locked_until is not null and s.admin_locked_until > now() then
    raise exception 'ADMIN_LOCKED';
  end if;
  if extensions.crypt(p_admin_pin, s.admin_pin_hash) <> s.admin_pin_hash then
    update settings set admin_failed = admin_failed + 1 where id = 1;
    update settings set admin_failed = 0, admin_locked_until = now() + interval '5 minutes'
      where id = 1 and admin_failed >= 5;
    raise exception 'ADMIN_PIN_WRONG';
  end if;
  if least(p_print_bundle, p_print_single, p_copy_bundle, p_copy_single) < 0 then
    raise exception 'BAD_RATE';
  end if;
  update settings set admin_failed = 0 where id = 1;
  old_r := get_rates();
  update settings set print_bundle_price = p_print_bundle, print_single_price = p_print_single,
                      copy_bundle_price = p_copy_bundle, copy_single_price = p_copy_single,
                      updated_at = now() where id = 1;
  insert into audit_log (action, before, after) values ('rates_change', old_r, get_rates());
  return get_rates();
end $$;

-- --------------------------------------------------------------- entries ---
drop function if exists public.add_entry(text, text, int, numeric, int, text);
create or replace function public.add_entry(
  p_token text, p_type text, p_quantity int, p_final_price numeric,
  p_waste int, p_note text, p_payment_mode text default 'cash')
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare s settings%rowtype; calc numeric; row_ entries%rowtype; v_sid uuid; v_sname text;
begin
  perform _require_session(p_token, 'staff');
  select staff_id, staff_name into v_sid, v_sname from sessions where token = p_token;
  if p_type not in ('print', 'photocopy') then raise exception 'BAD_TYPE'; end if;
  if p_payment_mode not in ('cash', 'transfer') then raise exception 'BAD_PAYMENT'; end if;
  if p_quantity is null or p_quantity < 1 then raise exception 'BAD_QTY'; end if;
  select * into s from settings where id = 1;
  -- The calculated price is always computed on the server from the saved rates.
  if p_type = 'print' then
    calc := (p_quantity / 2) * s.print_bundle_price + (p_quantity % 2) * s.print_single_price;
  else
    calc := (p_quantity / 3) * s.copy_bundle_price + (p_quantity % 3) * s.copy_single_price;
  end if;
  insert into entries (type, quantity, calculated_price, final_price, adjusted, waste_sheets, note, payment_mode, staff_id, staff_name)
  values (p_type, p_quantity, calc, coalesce(p_final_price, calc),
          coalesce(p_final_price, calc) <> calc, coalesce(p_waste, 0), nullif(trim(coalesce(p_note, '')), ''), p_payment_mode, v_sid, v_sname)
  returning * into row_;
  return to_jsonb(row_);
end $$;

-- Edit keeps the price rule as saved when the edit changes quantity: the price is
-- recalculated from the CURRENT rates only if quantity or type changed and no
-- explicit final price is supplied.
drop function if exists public.update_entry(text, uuid, int, numeric, int, text, boolean);
create or replace function public.update_entry(
  p_token text, p_id uuid, p_quantity int, p_final_price numeric,
  p_waste int, p_note text, p_recalculate boolean, p_payment_mode text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare s settings%rowtype; old_ entries%rowtype; new_ entries%rowtype; calc numeric; fin numeric;
begin
  perform _require_session(p_token, 'staff');
  select * into old_ from entries where id = p_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  if old_.handover_id is not null then raise exception 'HANDED_OVER_LOCKED'; end if;
  if p_quantity is null or p_quantity < 1 then raise exception 'BAD_QTY'; end if;
  if p_payment_mode is not null and p_payment_mode not in ('cash', 'transfer') then raise exception 'BAD_PAYMENT'; end if;
  select * into s from settings where id = 1;

  if p_recalculate or p_quantity <> old_.quantity then
    if old_.type = 'print' then
      calc := (p_quantity / 2) * s.print_bundle_price + (p_quantity % 2) * s.print_single_price;
    else
      calc := (p_quantity / 3) * s.copy_bundle_price + (p_quantity % 3) * s.copy_single_price;
    end if;
  else
    calc := old_.calculated_price;
  end if;
  fin := coalesce(p_final_price, calc);

  update entries set quantity = p_quantity, calculated_price = calc, final_price = fin,
         adjusted = (fin <> calc), waste_sheets = coalesce(p_waste, 0),
         note = nullif(trim(coalesce(p_note, '')), ''), updated_at = now(), edited = true,
         payment_mode = coalesce(p_payment_mode, old_.payment_mode)
   where id = p_id returning * into new_;

  insert into audit_log (entry_id, action, before, after)
  values (p_id, 'edit', to_jsonb(old_), to_jsonb(new_));
  return to_jsonb(new_);
end $$;

create or replace function public.delete_entry(p_token text, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare old_ entries%rowtype;
begin
  perform _require_session(p_token, 'staff');
  select * into old_ from entries where id = p_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  if old_.handover_id is not null then raise exception 'HANDED_OVER_LOCKED'; end if;
  insert into audit_log (entry_id, action, before) values (p_id, 'delete', to_jsonb(old_));
  delete from entries where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- Entries in a date range (ISO timestamps built in the browser from local days).
create or replace function public.list_entries(p_token text, p_from timestamptz, p_to timestamptz, p_type text default null)
returns setof entries
language plpgsql security definer set search_path = public
as $$
begin
  perform _require_session(p_token, 'staff');
  return query
    select * from entries
    where created_at >= p_from and created_at <= p_to
      and (p_type is null or type = p_type)
    order by created_at desc;
end $$;

-- Name of the person behind a session (for the welcome message).
create or replace function public.whoami(p_token text)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('role', role, 'staff_name', staff_name)
    from sessions where token = p_token and expires_at > now();
$$;

-- ----------------------------------------------------------------- admin ---
-- Staff management (admin only). A new staff member gets a temporary 4-digit PIN chosen by
-- the admin (not 0000, and not one already used) and must change it on first login.
drop function if exists public.admin_reset_staff_pin(text);

create or replace function public.admin_list_staff(p_token text)
returns table (id uuid, name text, pin_changed boolean, active boolean, created_at timestamptz, entry_count bigint)
language plpgsql security definer set search_path = public
as $$
begin
  perform _require_session(p_token, 'admin');
  return query
    select st.id, st.name, st.pin_changed, st.active, st.created_at,
           (select count(*) from entries e where e.staff_id = st.id)
      from staff st order by st.active desc, lower(st.name);
end $$;

create or replace function public.admin_add_staff(p_token text, p_name text, p_temp_pin text)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare v_name text := trim(coalesce(p_name, '')); v_id uuid;
begin
  perform _require_session(p_token, 'admin');
  if char_length(v_name) < 1 or char_length(v_name) > 40 then raise exception 'BAD_NAME'; end if;
  if p_temp_pin !~ '^[0-9]{4}$' then raise exception 'PIN_FORMAT'; end if;
  if p_temp_pin = '0000' then raise exception 'PIN_DEFAULT'; end if;
  if exists (select 1 from staff where active and lower(name) = lower(v_name)) then raise exception 'NAME_TAKEN'; end if;
  if exists (select 1 from staff where active and extensions.crypt(p_temp_pin, pin_hash) = pin_hash) then raise exception 'PIN_TAKEN'; end if;
  insert into staff (name, pin_hash, pin_changed)
  values (v_name, extensions.crypt(p_temp_pin, extensions.gen_salt('bf')), false) returning id into v_id;
  insert into audit_log (action, after) values ('staff_add', jsonb_build_object('name', v_name));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.admin_rename_staff(p_token text, p_id uuid, p_name text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_name text := trim(coalesce(p_name, '')); old_ text;
begin
  perform _require_session(p_token, 'admin');
  if char_length(v_name) < 1 or char_length(v_name) > 40 then raise exception 'BAD_NAME'; end if;
  select name into old_ from staff where id = p_id;
  if old_ is null then raise exception 'NOT_FOUND'; end if;
  if exists (select 1 from staff where active and id <> p_id and lower(name) = lower(v_name)) then raise exception 'NAME_TAKEN'; end if;
  update staff set name = v_name where id = p_id;
  update sessions set staff_name = v_name where staff_id = p_id;
  insert into audit_log (action, before, after) values ('staff_rename', jsonb_build_object('name', old_), jsonb_build_object('name', v_name));
  return jsonb_build_object('ok', true);
end $$;

-- Reset one person's PIN to a new temporary PIN chosen by the admin. They must change it at next login.
create or replace function public.admin_reset_staff_pin(p_token text, p_id uuid, p_temp_pin text)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare v_name text;
begin
  perform _require_session(p_token, 'admin');
  select name into v_name from staff where id = p_id and active;
  if v_name is null then raise exception 'NOT_FOUND'; end if;
  if p_temp_pin !~ '^[0-9]{4}$' then raise exception 'PIN_FORMAT'; end if;
  if p_temp_pin = '0000' then raise exception 'PIN_DEFAULT'; end if;
  if exists (select 1 from staff where active and id <> p_id and extensions.crypt(p_temp_pin, pin_hash) = pin_hash) then raise exception 'PIN_TAKEN'; end if;
  update staff set pin_hash = extensions.crypt(p_temp_pin, extensions.gen_salt('bf')), pin_changed = false where id = p_id;
  update settings set staff_failed = 0, staff_locked_until = null, updated_at = now() where id = 1;
  delete from sessions where staff_id = p_id;
  insert into audit_log (action, after) values ('pin_reset', jsonb_build_object('target', 'staff', 'name', v_name));
  return jsonb_build_object('ok', true);
end $$;

-- Remove = deactivate (their PIN stops working at once). Their past entries keep their name.
create or replace function public.admin_set_staff_active(p_token text, p_id uuid, p_active boolean)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_name text;
begin
  perform _require_session(p_token, 'admin');
  select name into v_name from staff where id = p_id;
  if v_name is null then raise exception 'NOT_FOUND'; end if;
  if p_active and exists (select 1 from staff where active and id <> p_id and lower(name) = lower(v_name)) then raise exception 'NAME_TAKEN'; end if;
  update staff set active = p_active where id = p_id;
  if not p_active then delete from sessions where staff_id = p_id; end if;
  insert into audit_log (action, after) values (case when p_active then 'staff_restore' else 'staff_remove' end, jsonb_build_object('name', v_name));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_audit(p_token text, p_limit int default 200)
returns setof audit_log
language plpgsql security definer set search_path = public
as $$
begin
  perform _require_session(p_token, 'admin');
  return query select * from audit_log order by created_at desc limit least(coalesce(p_limit, 200), 1000);
end $$;

create or replace function public.admin_export_all(p_token text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  perform _require_session(p_token, 'admin');
  return jsonb_build_object(
    'exported_at', now(),
    'rates', get_rates(),
    'entries', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from entries e), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at) from expenses x), '[]'::jsonb),
    'handovers', coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at) from handovers h), '[]'::jsonb),
    'pending_jobs', coalesce((select jsonb_agg(to_jsonb(j) order by j.received_at) from pending_jobs j), '[]'::jsonb),
    'audit_log', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at) from audit_log a), '[]'::jsonb));
end $$;

-- Restore from a backup file produced by admin_export_all. Existing ids are kept.
create or replace function public.admin_restore(p_token text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare n int := 0; nx int := 0; npj int := 0; e jsonb; h jsonb; x jsonb; j jsonb;
begin
  perform _require_session(p_token, 'admin');
  -- Handovers first, so restored entries and expenses can point at them.
  for h in select * from jsonb_array_elements(coalesce(p_data -> 'handovers', '[]'::jsonb)) loop
    insert into handovers (id, from_date, to_date, collected, expenses, amount, cash, transfer, entry_count, expense_count, note, staff_name, created_at)
    values ((h ->> 'id')::uuid, (h ->> 'from_date')::date, (h ->> 'to_date')::date, (h ->> 'collected')::numeric,
            (h ->> 'expenses')::numeric, (h ->> 'amount')::numeric, coalesce((h ->> 'cash')::numeric, 0), coalesce((h ->> 'transfer')::numeric, 0),
            coalesce((h ->> 'entry_count')::int, 0), coalesce((h ->> 'expense_count')::int, 0), h ->> 'note', nullif(h ->> 'staff_name', ''),
            coalesce((h ->> 'created_at')::timestamptz, now()))
    on conflict (id) do nothing;
  end loop;
  for e in select * from jsonb_array_elements(coalesce(p_data -> 'entries', '[]'::jsonb)) loop
    insert into entries (id, type, quantity, calculated_price, final_price, adjusted, waste_sheets, note, created_at, updated_at, edited, payment_mode, staff_name, handover_id)
    values ((e ->> 'id')::uuid, e ->> 'type', (e ->> 'quantity')::int, (e ->> 'calculated_price')::numeric,
            (e ->> 'final_price')::numeric, coalesce((e ->> 'adjusted')::boolean, false),
            coalesce((e ->> 'waste_sheets')::int, 0), e ->> 'note',
            coalesce((e ->> 'created_at')::timestamptz, now()), coalesce((e ->> 'updated_at')::timestamptz, now()),
            coalesce((e ->> 'edited')::boolean, false), coalesce(nullif(e ->> 'payment_mode', ''), 'cash'), nullif(e ->> 'staff_name', ''),
            (select hh.id from handovers hh where hh.id = nullif(e ->> 'handover_id', '')::uuid))
    on conflict (id) do nothing;
    if found then n := n + 1; end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_data -> 'expenses', '[]'::jsonb)) loop
    insert into expenses (id, amount, description, paid_from, expense_date, staff_name, handover_id, created_at)
    values ((x ->> 'id')::uuid, (x ->> 'amount')::numeric, x ->> 'description', coalesce(nullif(x ->> 'paid_from', ''), 'cash'),
            (x ->> 'expense_date')::date, nullif(x ->> 'staff_name', ''),
            (select hh.id from handovers hh where hh.id = nullif(x ->> 'handover_id', '')::uuid),
            coalesce((x ->> 'created_at')::timestamptz, now()))
    on conflict (id) do nothing;
    if found then nx := nx + 1; end if;
  end loop;
  for j in select * from jsonb_array_elements(coalesce(p_data -> 'pending_jobs', '[]'::jsonb)) loop
    insert into pending_jobs (id, customer_name, print_qty, print_price, copy_qty, copy_price, payment_mode, note, status, received_at, received_by,
                              completed_at, completed_by, cancelled_at, cancelled_by, cancel_reason, entry_ids)
    values ((j ->> 'id')::uuid, j ->> 'customer_name', coalesce((j ->> 'print_qty')::int, 0), coalesce((j ->> 'print_price')::numeric, 0),
            coalesce((j ->> 'copy_qty')::int, 0), coalesce((j ->> 'copy_price')::numeric, 0), coalesce(nullif(j ->> 'payment_mode', ''), 'cash'), j ->> 'note',
            coalesce(nullif(j ->> 'status', ''), 'pending'), coalesce((j ->> 'received_at')::timestamptz, now()), j ->> 'received_by',
            (j ->> 'completed_at')::timestamptz, j ->> 'completed_by', (j ->> 'cancelled_at')::timestamptz, j ->> 'cancelled_by', j ->> 'cancel_reason',
            coalesce(array(select jsonb_array_elements_text(coalesce(j -> 'entry_ids', '[]'::jsonb)))::uuid[], '{}'))
    on conflict (id) do nothing;
    if found then npj := npj + 1; end if;
  end loop;
  insert into audit_log (action, after) values ('restore', jsonb_build_object('entries_added', n, 'expenses_added', nx, 'pending_added', npj));
  return jsonb_build_object('ok', true, 'entries_added', n, 'expenses_added', nx, 'pending_added', npj);
end $$;

-- Daily automatic backup: the app calls this after login. It stores one
-- snapshot per day and keeps the latest 60.
create or replace function public.ensure_daily_backup(p_token text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare today date := (now() at time zone 'Africa/Lagos')::date; cnt int;
begin
  perform _require_session(p_token, 'staff');
  if exists (select 1 from backups where backup_day = today) then
    return jsonb_build_object('created', false);
  end if;
  select count(*) into cnt from entries;
  insert into backups (backup_day, entry_count, data)
  values (today, cnt, jsonb_build_object('rates', get_rates(),
          'entries', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from entries e), '[]'::jsonb),
          'expenses', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at) from expenses x), '[]'::jsonb),
          'handovers', coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at) from handovers h), '[]'::jsonb),
          'pending_jobs', coalesce((select jsonb_agg(to_jsonb(j) order by j.received_at) from pending_jobs j), '[]'::jsonb)));
  delete from backups where backup_day < today - 60;
  return jsonb_build_object('created', true, 'entries', cnt);
end $$;

create or replace function public.admin_list_backups(p_token text)
returns table (id uuid, backup_day date, entry_count int, created_at timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
  perform _require_session(p_token, 'admin');
  return query select b.id, b.backup_day, b.entry_count, b.created_at from backups b order by b.backup_day desc;
end $$;

create or replace function public.admin_get_backup(p_token text, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare d jsonb;
begin
  perform _require_session(p_token, 'admin');
  select data into d from backups where id = p_id;
  return d;
end $$;


-- --------------------------------------------- expenses and handover (new) ---
create or replace function public.add_expense(
  p_token text, p_amount numeric, p_description text, p_paid_from text default 'cash', p_date date default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare today date := (now() at time zone 'Africa/Lagos')::date; d date; v_sid uuid; v_sname text; row_ expenses%rowtype;
begin
  perform _require_session(p_token, 'staff');
  select staff_id, staff_name into v_sid, v_sname from sessions where token = p_token;
  if p_amount is null or p_amount <= 0 then raise exception 'BAD_AMOUNT'; end if;
  if char_length(trim(coalesce(p_description, ''))) < 1 or char_length(trim(p_description)) > 200 then raise exception 'BAD_DESC'; end if;
  if p_paid_from not in ('cash', 'transfer') then raise exception 'BAD_PAYMENT'; end if;
  d := coalesce(p_date, today);
  if d > today then raise exception 'BAD_DATE'; end if;
  insert into expenses (amount, description, paid_from, expense_date, staff_id, staff_name)
  values (p_amount, trim(p_description), p_paid_from, d, v_sid, v_sname) returning * into row_;
  return to_jsonb(row_);
end $$;

create or replace function public.delete_expense(p_token text, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare old_ expenses%rowtype;
begin
  perform _require_session(p_token, 'staff');
  select * into old_ from expenses where id = p_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  if old_.handover_id is not null then raise exception 'HANDED_OVER_LOCKED'; end if;
  insert into audit_log (action, before) values ('expense_delete', to_jsonb(old_));
  delete from expenses where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- Expenses by the day they were made (dates are plain YYYY-MM-DD from the date picker).
create or replace function public.list_expenses(p_token text, p_from date, p_to date)
returns setof expenses
language plpgsql security definer set search_path = public
as $$
begin
  perform _require_session(p_token, 'staff');
  return query select * from expenses where expense_date between p_from and p_to order by expense_date desc, created_at desc;
end $$;

-- Totals of everything NOT yet handed over inside a date range (Africa/Lagos days).
create or replace function public._handover_totals(p_from date, p_to date)
returns jsonb
language sql security definer set search_path = public
as $$
  select jsonb_build_object(
    'from_date', p_from, 'to_date', p_to,
    'collected_cash',     coalesce((select sum(final_price) from entries where handover_id is null and payment_mode = 'cash'
                                     and (created_at at time zone 'Africa/Lagos')::date between p_from and p_to), 0),
    'collected_transfer', coalesce((select sum(final_price) from entries where handover_id is null and payment_mode = 'transfer'
                                     and (created_at at time zone 'Africa/Lagos')::date between p_from and p_to), 0),
    'entry_count',        (select count(*) from entries where handover_id is null
                            and (created_at at time zone 'Africa/Lagos')::date between p_from and p_to),
    'expense_cash',       coalesce((select sum(amount) from expenses where handover_id is null and paid_from = 'cash'
                                     and expense_date between p_from and p_to), 0),
    'expense_transfer',   coalesce((select sum(amount) from expenses where handover_id is null and paid_from = 'transfer'
                                     and expense_date between p_from and p_to), 0),
    'expense_count',      (select count(*) from expenses where handover_id is null and expense_date between p_from and p_to));
$$;

-- What is available now (everything not handed over yet, all dates).
create or replace function public.balance_summary(p_token text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare t jsonb; since date;
begin
  perform _require_session(p_token, 'staff');
  select least(
    (select min((created_at at time zone 'Africa/Lagos')::date) from entries where handover_id is null),
    (select min(expense_date) from expenses where handover_id is null)) into since;
  t := _handover_totals(coalesce(since, (now() at time zone 'Africa/Lagos')::date), (now() at time zone 'Africa/Lagos')::date);
  return t || jsonb_build_object('since', since);
end $$;

create or replace function public.handover_preview(p_token text, p_from date, p_to date)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  perform _require_session(p_token, 'staff');
  if p_from is null or p_to is null or p_from > p_to then raise exception 'BAD_RANGE'; end if;
  return _handover_totals(p_from, p_to);
end $$;

create or replace function public.create_handover(p_token text, p_from date, p_to date, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare t jsonb; v_sname text; row_ handovers%rowtype; today date := (now() at time zone 'Africa/Lagos')::date;
begin
  perform _require_session(p_token, 'staff');
  select staff_name into v_sname from sessions where token = p_token;
  if p_from is null or p_to is null or p_from > p_to or p_to > today then raise exception 'BAD_RANGE'; end if;
  t := _handover_totals(p_from, p_to);
  if (t ->> 'entry_count')::int = 0 and (t ->> 'expense_count')::int = 0 then raise exception 'NOTHING_TO_HAND_OVER'; end if;
  insert into handovers (from_date, to_date, collected, expenses, amount, cash, transfer, entry_count, expense_count, note, staff_name)
  values (p_from, p_to,
          (t ->> 'collected_cash')::numeric + (t ->> 'collected_transfer')::numeric,
          (t ->> 'expense_cash')::numeric + (t ->> 'expense_transfer')::numeric,
          (t ->> 'collected_cash')::numeric + (t ->> 'collected_transfer')::numeric - (t ->> 'expense_cash')::numeric - (t ->> 'expense_transfer')::numeric,
          (t ->> 'collected_cash')::numeric - (t ->> 'expense_cash')::numeric,
          (t ->> 'collected_transfer')::numeric - (t ->> 'expense_transfer')::numeric,
          (t ->> 'entry_count')::int, (t ->> 'expense_count')::int, nullif(trim(coalesce(p_note, '')), ''), v_sname)
  returning * into row_;
  update entries  set handover_id = row_.id where handover_id is null and (created_at at time zone 'Africa/Lagos')::date between p_from and p_to;
  update expenses set handover_id = row_.id where handover_id is null and expense_date between p_from and p_to;
  insert into audit_log (action, after) values ('handover', to_jsonb(row_));
  return to_jsonb(row_);
end $$;

create or replace function public.list_handovers(p_token text, p_limit int default 20)
returns setof handovers
language plpgsql security definer set search_path = public
as $$
begin
  perform _require_session(p_token, 'staff');
  return query select * from handovers order by created_at desc limit least(coalesce(p_limit, 20), 200);
end $$;

-- Admin only: take a handover back. Its entries and expenses count as available again.
create or replace function public.admin_undo_handover(p_token text, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare old_ handovers%rowtype;
begin
  perform _require_session(p_token, 'admin');
  select * into old_ from handovers where id = p_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  insert into audit_log (action, before) values ('handover_undo', to_jsonb(old_));
  delete from handovers where id = p_id;   -- entries / expenses fall back to "not handed over"
  return jsonb_build_object('ok', true);
end $$;

-- One customer, printing and photocopy together: saved as two normal entries in one go
-- (all or nothing). Items: [{"type":"print","quantity":3,"final_price":null,"waste":0}, ...]
create or replace function public.add_entries(p_token text, p_items jsonb, p_payment_mode text default 'cash', p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare it jsonb; res jsonb := '[]'::jsonb;
begin
  perform _require_session(p_token, 'staff');
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 2 then raise exception 'BAD_ITEMS'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    res := res || jsonb_build_array(public.add_entry(
      p_token, it ->> 'type', (it ->> 'quantity')::int, nullif(it ->> 'final_price', '')::numeric,
      coalesce(nullif(it ->> 'waste', '')::int, 0), p_note, p_payment_mode));
  end loop;
  return res;
end $$;


-- ------------------------------------------------------ pending jobs (paid in advance) ---
create or replace function public.add_pending(
  p_token text, p_name text, p_print_qty int, p_print_price numeric, p_copy_qty int, p_copy_price numeric,
  p_payment_mode text default 'cash', p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_sname text; row_ pending_jobs%rowtype; pq int := coalesce(p_print_qty, 0); cq int := coalesce(p_copy_qty, 0);
        pp numeric := coalesce(p_print_price, 0); cp numeric := coalesce(p_copy_price, 0);
begin
  perform _require_session(p_token, 'staff');
  select staff_name into v_sname from sessions where token = p_token;
  if char_length(trim(coalesce(p_name, ''))) < 1 or char_length(trim(p_name)) > 60 then raise exception 'BAD_CUSTOMER'; end if;
  if p_payment_mode not in ('cash', 'transfer') then raise exception 'BAD_PAYMENT'; end if;
  if pq < 0 or cq < 0 or pq + cq < 1 then raise exception 'BAD_ITEMS'; end if;
  if (pq > 0 and pp <= 0) or (cq > 0 and cp <= 0) then raise exception 'BAD_AMOUNT'; end if;
  insert into pending_jobs (customer_name, print_qty, print_price, copy_qty, copy_price, payment_mode, note, received_by)
  values (trim(p_name), pq, case when pq > 0 then pp else 0 end, cq, case when cq > 0 then cp else 0 end,
          p_payment_mode, nullif(trim(coalesce(p_note, '')), ''), v_sname)
  returning * into row_;
  return to_jsonb(row_);
end $$;

-- p_status: 'pending' (oldest first) or 'done' / 'cancelled' (latest 60)
create or replace function public.list_pending(p_token text, p_status text default 'pending')
returns setof pending_jobs
language plpgsql security definer set search_path = public
as $$
begin
  perform _require_session(p_token, 'staff');
  if p_status = 'pending' then
    return query select * from pending_jobs where status = 'pending' order by received_at asc;
  else
    return query select * from pending_jobs where status = case when p_status = 'cancelled' then 'cancelled' else 'done' end
                 order by coalesce(completed_at, cancelled_at) desc limit 60;
  end if;
end $$;

create or replace function public.pending_summary(p_token text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  perform _require_session(p_token, 'staff');
  return (select jsonb_build_object(
    'count', count(*),
    'held_cash',     coalesce(sum(print_price + copy_price) filter (where payment_mode = 'cash'), 0),
    'held_transfer', coalesce(sum(print_price + copy_price) filter (where payment_mode = 'transfer'), 0),
    'oldest', min((received_at at time zone 'Africa/Lagos')::date))
    from pending_jobs where status = 'pending');
end $$;

-- The job is done: the held money becomes normal entries (dated now, logged by whoever did the job).
create or replace function public.complete_pending(p_token text, p_id uuid, p_print_waste int default 0, p_copy_waste int default 0)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare j pending_jobs%rowtype; v_sname text; ids uuid[] := '{}'; e jsonb; nt text; out jsonb := '[]'::jsonb;
begin
  perform _require_session(p_token, 'staff');
  select staff_name into v_sname from sessions where token = p_token;
  select * into j from pending_jobs where id = p_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if j.status <> 'pending' then raise exception 'NOT_PENDING'; end if;
  nt := left('Paid in advance: ' || j.customer_name || coalesce(' - ' || j.note, ''), 200);
  if j.print_qty > 0 then
    e := add_entry(p_token, 'print', j.print_qty, j.print_price, coalesce(p_print_waste, 0), nt, j.payment_mode);
    ids := ids || (e ->> 'id')::uuid; out := out || jsonb_build_array(e);
  end if;
  if j.copy_qty > 0 then
    e := add_entry(p_token, 'photocopy', j.copy_qty, j.copy_price, coalesce(p_copy_waste, 0), nt, j.payment_mode);
    ids := ids || (e ->> 'id')::uuid; out := out || jsonb_build_array(e);
  end if;
  update pending_jobs set status = 'done', completed_at = now(), completed_by = v_sname, entry_ids = ids where id = p_id;
  return jsonb_build_object('entries', out);
end $$;

-- The customer takes the money back. Staff or admin can cancel; a reason is required and the audit trail
-- keeps who did it. Cancelling never creates an entry, so a cancelled job never appears in any report.
drop function if exists public.admin_cancel_pending(text, uuid, text);
create or replace function public.cancel_pending(p_token text, p_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare j pending_jobs%rowtype; v_sname text;
begin
  perform _require_session(p_token, 'staff');
  select staff_name into v_sname from sessions where token = p_token;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'BAD_REASON'; end if;
  select * into j from pending_jobs where id = p_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if j.status <> 'pending' then raise exception 'NOT_PENDING'; end if;
  insert into audit_log (action, before, after)
  values ('pending_cancel', to_jsonb(j), jsonb_build_object('reason', trim(p_reason), 'by', coalesce(v_sname, 'Admin')));
  update pending_jobs set status = 'cancelled', cancelled_at = now(), cancelled_by = coalesce(v_sname, 'Admin'), cancel_reason = trim(p_reason) where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- An entry saved as "job done" by mistake goes back to pending: the entry is removed from the records and
-- balance, and a pending job is created with the same amount, payment mode and original received date.
create or replace function public.entry_to_pending(p_token text, p_id uuid, p_name text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare old_ entries%rowtype; row_ pending_jobs%rowtype; v_sname text;
begin
  perform _require_session(p_token, 'staff');
  select staff_name into v_sname from sessions where token = p_token;
  if char_length(trim(coalesce(p_name, ''))) < 1 or char_length(trim(p_name)) > 60 then raise exception 'BAD_CUSTOMER'; end if;
  select * into old_ from entries where id = p_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if old_.handover_id is not null then raise exception 'HANDED_OVER_LOCKED'; end if;
  if old_.final_price <= 0 then raise exception 'BAD_AMOUNT'; end if;
  insert into pending_jobs (customer_name, print_qty, print_price, copy_qty, copy_price, payment_mode, note, received_at, received_by)
  values (trim(p_name),
          case when old_.type = 'print' then old_.quantity else 0 end, case when old_.type = 'print' then old_.final_price else 0 end,
          case when old_.type = 'photocopy' then old_.quantity else 0 end, case when old_.type = 'photocopy' then old_.final_price else 0 end,
          old_.payment_mode, nullif(trim(coalesce(old_.note, '')), ''), old_.created_at, coalesce(old_.staff_name, v_sname))
  returning * into row_;
  insert into audit_log (entry_id, action, before, after) values (p_id, 'to_pending', to_jsonb(old_), to_jsonb(row_));
  delete from entries where id = p_id;
  return to_jsonb(row_);
end $$;

-- ----------------------------------------------------------------- grants --
revoke all on function
  public._require_session(text, text) from public, anon, authenticated;

grant execute on function
  public.login(text, text),
  public.logout(text),
  public.change_own_pin(text, text),
  public.get_rates(),
  public.set_rates(text, text, numeric, numeric, numeric, numeric),
  public.add_entry(text, text, int, numeric, int, text, text),
  public.update_entry(text, uuid, int, numeric, int, text, boolean, text),
  public.delete_entry(text, uuid),
  public.list_entries(text, timestamptz, timestamptz, text),
  public.admin_list_staff(text),
  public.admin_add_staff(text, text, text),
  public.admin_rename_staff(text, uuid, text),
  public.admin_reset_staff_pin(text, uuid, text),
  public.admin_set_staff_active(text, uuid, boolean),
  public.whoami(text),
  public.admin_audit(text, int),
  public.admin_export_all(text),
  public.admin_restore(text, jsonb),
  public.ensure_daily_backup(text),
  public.admin_list_backups(text),
  public.admin_get_backup(text, uuid),
  public.add_expense(text, numeric, text, text, date),
  public.delete_expense(text, uuid),
  public.list_expenses(text, date, date),
  public.balance_summary(text),
  public.handover_preview(text, date, date),
  public.create_handover(text, date, date, text),
  public.list_handovers(text, int),
  public.admin_undo_handover(text, uuid),
  public.add_entries(text, jsonb, text, text),
  public.add_pending(text, text, int, numeric, int, numeric, text, text),
  public.list_pending(text, text),
  public.pending_summary(text),
  public.complete_pending(text, uuid, int, int),
  public.cancel_pending(text, uuid, text),
  public.entry_to_pending(text, uuid, text)
to anon, authenticated;
revoke all on function public._handover_totals(date, date) from public, anon, authenticated;
