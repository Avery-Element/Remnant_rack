-- ============================================================
-- Remnant Rack — tables, roles, permissions, functions
-- ============================================================
-- Runs on the Stanley Supabase project (same accounts as Stanley and the Shipping Dashboard).
-- Run in Supabase Dashboard → SQL Editor → New Query, then 002_rem_schedules.sql.
-- Every object is prefixed rem_ so nothing collides with Stanley's or Shipping's tables.
--
-- Roles (process notes, 2026-11-06, plus Admin):
--   Admin            everything, plus roles, lists and running the cutlist check by hand
--   Programmer       Create and Log · Reserve for Production (log, edit, reserve, release)
--   CNC Operator     Label and Store · Retrieve and Use · Update the Log (labeled, used)
--   Production Lead  Audit Monthly: everything a Programmer can, plus Remove (scrap) with a reason
--   View Only        read and search
--
-- Status flow:
--   Programmed - Not Cut  → set when a remnant is logged. The 10-minute cutlist check flips it to
--   Available             when the remnant's Source Program shows a Qty Ran on the cutlist's Current tab.
--   Reserved              a Programmer picked it for a program (reserved_for = that program)
--   Used                  the CNC Operator ran it
--   Removed               audit: can't be used within the backlog (reason recorded)
-- ============================================================

-- ── SETTINGS ─────────────────────────────────────────────────────────────────
create table public.rem_settings (
  id               boolean primary key default true check (id),
  time_zone        text not null default 'America/Los_Angeles',
  cutlist_sheet_id text not null default '1Xurg37TmaSMWWgBuP_Ncb860ZXlSLyKNyMVMFS-HxIg',   -- "Daily Program Cutlist test"
  cutlist_range    text not null default '''Current''!A2:I',                              -- A date … F FILE NAME … D Qty Ran
  aging_days       integer not null default 90,      -- "sitting too long" highlight
  -- Dropdown lists (Admin → Lists). Finishes are suggestions: any typed finish is accepted.
  materials        text[] not null default array['TFL', 'HPL', 'Plywood', 'Clear Acrylic', 'Frosted Acrylic'],
  thicknesses      numeric[] not null default array[1.125, 0.75, 0.5, 0.25],
  locations        text[] not null default array['Rack A', 'Rack B', 'Rack C', 'Rack D', 'Rack E', 'Rack F', 'Rack G', 'Rack H'],
  finishes         text[] not null default array['L01 - Modern Ash', 'L02 - Uptown', 'L03 - White', 'L04 - Modern Oak', 'L05 - Black',
                                                 'L06 - Slate Gray', 'L07 - Fog Gray', 'L08 - Hard Rock Maple', 'L10 - Blond Echo',
                                                 'L11 - Studio Teak', 'L12 - Noce'],
  updated_at       timestamptz default now()
);
insert into public.rem_settings default values;


-- ── ROLES (separate from Stanley's user_roles and Shipping's ship_user_roles) ─
create table public.rem_user_roles (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  email       text,
  role        text not null check (role in ('Admin', 'Programmer', 'CNC Operator', 'Production Lead', 'View Only')),
  created_at  timestamptz default now()
);


-- ── REMNANTS ────────────────────────────────────────────────────────────────
create sequence public.rem_remnant_seq;

create table public.rem_remnants (
  id              uuid primary key default gen_random_uuid(),
  tag             text not null unique default 'R-' || lpad(nextval('public.rem_remnant_seq')::text, 4, '0'),  -- R-0001 …
  material        text not null,
  finish          text not null,                  -- "L03 - White" or anything typed
  thickness       numeric(5,3) not null,          -- inches: 1.125, 0.75, 0.5, 0.25
  length_in       numeric(7,3) not null check (length_in > 0),
  width_in        numeric(7,3) not null check (width_in > 0),
  location        text not null,                  -- bin / rack
  source_program  text,                           -- cutlist FILE NAME the remnant comes off of
  status          text not null default 'Programmed - Not Cut'
                  check (status in ('Programmed - Not Cut', 'Available', 'Reserved', 'Used', 'Removed')),
  reserved_for    text,                           -- program it's reserved for
  notes           text,
  labeled         boolean not null default false, -- CNC Operator: labeled and placed in the bin
  labeled_by      text,
  labeled_at      timestamptz,
  available_at    timestamptz,                    -- when it became Available (by the cutlist check or by hand)
  cut_detected_at timestamptz,                    -- the cutlist check that flipped it
  status_by       text,                           -- who last changed the status
  status_at       timestamptz,
  removal_reason  text,
  created_by      text not null default 'system',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  last_modified_by text
);
create index rem_remnants_status_idx on public.rem_remnants (status);
create index rem_remnants_program_idx on public.rem_remnants (lower(source_program)) where status = 'Programmed - Not Cut';

-- Field-level change log
create table public.rem_history (
  id          bigserial primary key,
  remnant_id  uuid not null references public.rem_remnants(id) on delete cascade,
  tag         text not null,
  field_name  text not null,
  old_value   text,
  new_value   text,
  source      text not null default 'user',       -- user | cutlist_sync | admin
  changed_by  text not null,
  changed_at  timestamptz not null default now()
);
create index rem_history_remnant_idx on public.rem_history (remnant_id, changed_at);

-- Cutlist check status (single row)
create table public.rem_cutlist_sync (
  id              boolean primary key default true check (id),
  last_synced_at  timestamptz,
  programs_ran    integer,                        -- rows on Current with a Qty Ran at the last check
  flipped         integer,                        -- remnants moved to Available at the last check
  last_error      text
);
insert into public.rem_cutlist_sync default values;


-- ── HELPERS ──────────────────────────────────────────────────────────────────
create or replace function public.rem_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.rem_user_roles where user_id = auth.uid();
$$;

create or replace function public.rem_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.rem_role() = 'Admin', false);
$$;

create or replace function public.rem_actor()
returns text language sql stable as $$
  select coalesce(auth.jwt() ->> 'email', nullif(current_setting('rem.actor', true), ''), 'system');
$$;

-- What the app needs at sign-in, alongside app_my_access() (shared accounts)
create or replace function public.rem_my_role()
returns text language sql stable security definer set search_path = public as $$
  select public.rem_role();
$$;


-- ── TRIGGERS: column guard by role, bookkeeping, history ─────────────────────
-- Direct client updates run as role "authenticated". Admin RPCs are SECURITY DEFINER and pass on purpose.
create or replace function public.rem_remnants_before_update()
returns trigger language plpgsql as $$
declare
  r text;
  status_change boolean := new.status is distinct from old.status;
begin
  if current_user in ('authenticated', 'anon') then
    r := public.rem_role();
    if r is null or r = 'View Only' then
      raise exception 'No permission to change remnants' using errcode = '42501';
    end if;

    -- Bookkeeping columns are never set by the client
    if new.tag is distinct from old.tag or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at or new.cut_detected_at is distinct from old.cut_detected_at then
      raise exception 'That field is read-only' using errcode = '42501';
    end if;

    if r = 'CNC Operator' then
      -- Label and Store, Update the Log: labeled flag and Used only; nothing else moves
      if (to_jsonb(new) - array['labeled', 'labeled_by', 'labeled_at', 'status', 'status_by', 'status_at', 'notes', 'updated_at', 'last_modified_by'])
         is distinct from
         (to_jsonb(old) - array['labeled', 'labeled_by', 'labeled_at', 'status', 'status_by', 'status_at', 'notes', 'updated_at', 'last_modified_by']) then
        raise exception 'CNC Operators can mark a remnant labeled or used, and add notes' using errcode = '42501';
      end if;
      if status_change and not (new.status = 'Used' and old.status in ('Available', 'Reserved')) then
        raise exception 'CNC Operators can only mark an Available or Reserved remnant as Used' using errcode = '42501';
      end if;
    elsif r in ('Programmer', 'Production Lead', 'Admin') then
      if status_change then
        if new.status = 'Removed' and r = 'Programmer' then
          raise exception 'Only a Production Lead or Admin can remove a remnant' using errcode = '42501';
        end if;
        if new.status = 'Removed' and coalesce(new.removal_reason, '') = '' then
          raise exception 'A reason is required to remove a remnant';
        end if;
        if new.status = 'Reserved' and coalesce(new.reserved_for, '') = '' then
          raise exception 'Enter the program the remnant is reserved for';
        end if;
      end if;
    end if;
  end if;

  if status_change then
    new.status_by := public.rem_actor();
    new.status_at := now();
    if new.status = 'Available' and old.status = 'Programmed - Not Cut' then
      new.available_at := coalesce(new.available_at, now());
    end if;
    if new.status <> 'Reserved' then new.reserved_for := null; end if;
    if new.status <> 'Removed' then new.removal_reason := null; end if;
  end if;
  if new.labeled is distinct from old.labeled then
    new.labeled_by := case when new.labeled then public.rem_actor() end;
    new.labeled_at := case when new.labeled then now() end;
  end if;
  new.updated_at := now();
  new.last_modified_by := public.rem_actor();
  return new;
end;
$$;

create trigger rem_remnants_before_update
before update on public.rem_remnants
for each row execute function public.rem_remnants_before_update();

create or replace function public.rem_remnants_after_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor text := public.rem_actor();
  v_src   text := coalesce(nullif(current_setting('rem.source', true), ''), 'user');
  f       text;
  o       jsonb := to_jsonb(old);
  n       jsonb := to_jsonb(new);
begin
  foreach f in array array['material', 'finish', 'thickness', 'length_in', 'width_in', 'location', 'source_program',
                           'status', 'reserved_for', 'notes', 'labeled', 'removal_reason'] loop
    if o -> f is distinct from n -> f then
      insert into public.rem_history (remnant_id, tag, field_name, old_value, new_value, source, changed_by)
      values (new.id, new.tag, f, o ->> f, n ->> f, v_src, v_actor);
    end if;
  end loop;
  return null;
end;
$$;

create trigger rem_remnants_after_update
after update on public.rem_remnants
for each row execute function public.rem_remnants_after_update();

-- Inserts: who logged it, plus one history row
create or replace function public.rem_remnants_before_insert()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    if public.rem_role() not in ('Programmer', 'Production Lead', 'Admin') then
      raise exception 'Only Programmers, Production Leads and Admins can log remnants' using errcode = '42501';
    end if;
    if new.status not in ('Programmed - Not Cut', 'Available') then
      raise exception 'A new remnant starts as Programmed - Not Cut (or Available if it already exists)';
    end if;
  end if;
  new.created_by := public.rem_actor();
  new.last_modified_by := public.rem_actor();
  new.status_by := public.rem_actor();
  new.status_at := now();
  if new.status = 'Available' then new.available_at := now(); end if;
  return new;
end;
$$;
create trigger rem_remnants_before_insert
before insert on public.rem_remnants
for each row execute function public.rem_remnants_before_insert();

create or replace function public.rem_remnants_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.rem_history (remnant_id, tag, field_name, old_value, new_value, source, changed_by)
  values (new.id, new.tag, 'status', null, new.status, 'user', public.rem_actor());
  return null;
end;
$$;
create trigger rem_remnants_after_insert
after insert on public.rem_remnants
for each row execute function public.rem_remnants_after_insert();


-- ── VIEW: everything a rack row needs ────────────────────────────────────────
create or replace view public.rem_board with (security_invoker = true) as
select r.*,
       round(r.length_in * r.width_in / 144, 1)                       as sq_ft,
       greatest(0, (now()::date - coalesce(r.available_at, r.created_at)::date)) as days_on_hand,
       (r.status = 'Available'
        and (now()::date - coalesce(r.available_at, r.created_at)::date) > s.aging_days) as aging
from public.rem_remnants r
cross join public.rem_settings s;


-- ── CUTLIST CHECK (sync-cutlist Edge Function, service role) ─────────────────
-- p_programs: ["43280", "43614 WS1", …] — FILE NAMEs on the Current tab that have a Qty Ran.
-- Every Programmed - Not Cut remnant whose Source Program matches one (trimmed, case-insensitive)
-- becomes Available. Returns how many were flipped.
create or replace function public.rem_apply_cutlist(p_programs jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  perform set_config('rem.actor', 'cutlist check', true);
  perform set_config('rem.source', 'cutlist_sync', true);
  with ran as (
    select distinct lower(trim(value)) as prog from jsonb_array_elements_text(p_programs) where trim(value) <> ''
  ), flipped as (
    update public.rem_remnants r
       set status = 'Available', cut_detected_at = now()
      from ran
     where r.status = 'Programmed - Not Cut'
       and lower(trim(coalesce(r.source_program, ''))) = ran.prog
     returning r.id
  )
  select count(*) into n from flipped;
  update public.rem_cutlist_sync
     set last_synced_at = now(), programs_ran = jsonb_array_length(p_programs), flipped = n, last_error = null
   where id;
  return n;
end;
$$;

create or replace function public.rem_record_sync_error(p_error text)
returns void language sql security definer set search_path = public as $$
  update public.rem_cutlist_sync set last_error = p_error where id;
$$;


-- ── USERS (Admin) ────────────────────────────────────────────────────────────
create or replace function public.rem_list_users()
returns table (user_id uuid, email text, username text, display_name text, disabled boolean, role text, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.rem_is_admin() then
    raise exception 'Only Admins can manage users' using errcode = '42501';
  end if;
  return query
    select u.id, u.email::text,
           (u.raw_user_meta_data ->> 'username')::text,
           coalesce(u.raw_user_meta_data ->> 'display_name', u.raw_user_meta_data ->> 'username', u.email)::text,
           coalesce((u.raw_user_meta_data ->> 'disabled')::boolean, false),
           r.role, u.last_sign_in_at
    from auth.users u
    left join public.rem_user_roles r on r.user_id = u.id
    order by 4;
end;
$$;

-- p_role null → remove access
create or replace function public.rem_set_user_role(p_user_id uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.rem_is_admin() then
    raise exception 'Only Admins can manage users' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() and p_role is distinct from 'Admin' then
    raise exception 'You cannot remove your own admin access';
  end if;
  if p_role is null then
    delete from public.rem_user_roles where user_id = p_user_id;
  else
    insert into public.rem_user_roles (user_id, email, role)
    select u.id, u.email, p_role from auth.users u where u.id = p_user_id
    on conflict (user_id) do update set role = excluded.role, email = excluded.email;
  end if;
end;
$$;

-- Lists (Admin)
create or replace function public.rem_update_settings(p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.rem_is_admin() then
    raise exception 'Only Admins can change settings' using errcode = '42501';
  end if;
  update public.rem_settings set
    materials   = coalesce((select array_agg(x) from jsonb_array_elements_text(p_patch -> 'materials') x), materials),
    finishes    = coalesce((select array_agg(x) from jsonb_array_elements_text(p_patch -> 'finishes') x), finishes),
    locations   = coalesce((select array_agg(x) from jsonb_array_elements_text(p_patch -> 'locations') x), locations),
    thicknesses = coalesce((select array_agg(x::numeric) from jsonb_array_elements_text(p_patch -> 'thicknesses') x), thicknesses),
    aging_days  = coalesce((p_patch ->> 'aging_days')::integer, aging_days),
    updated_at  = now()
  where id;
end;
$$;


-- ── ROW LEVEL SECURITY ───────────────────────────────────────────────────────
alter table public.rem_settings     enable row level security;
alter table public.rem_user_roles   enable row level security;
alter table public.rem_remnants     enable row level security;
alter table public.rem_history      enable row level security;
alter table public.rem_cutlist_sync enable row level security;

create policy "rem read" on public.rem_settings     for select to authenticated using (public.rem_role() is not null);
create policy "rem read" on public.rem_user_roles   for select to authenticated using (public.rem_role() is not null);
create policy "rem read" on public.rem_remnants     for select to authenticated using (public.rem_role() is not null);
create policy "rem read" on public.rem_history      for select to authenticated using (public.rem_role() is not null);
create policy "rem read" on public.rem_cutlist_sync for select to authenticated using (public.rem_role() is not null);

-- Writes: the triggers above decide what each role may change
create policy "rem insert" on public.rem_remnants for insert to authenticated
  with check (public.rem_role() in ('Programmer', 'Production Lead', 'Admin'));
create policy "rem update" on public.rem_remnants for update to authenticated
  using (public.rem_role() in ('Programmer', 'CNC Operator', 'Production Lead', 'Admin'))
  with check (public.rem_role() in ('Programmer', 'CNC Operator', 'Production Lead', 'Admin'));
create policy "rem delete" on public.rem_remnants for delete to authenticated
  using (public.rem_is_admin());

revoke all on public.rem_settings, public.rem_user_roles, public.rem_remnants, public.rem_history, public.rem_cutlist_sync
  from anon;
grant select on public.rem_board to authenticated;
revoke all on public.rem_board from anon;


-- ── FUNCTION PERMISSIONS (rem_ functions only) ───────────────────────────────
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'rem\_%'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

grant execute on function public.rem_role(), public.rem_is_admin(), public.rem_actor(), public.rem_my_role(),
                          public.rem_remnants_before_update(), public.rem_remnants_after_update(),
                          public.rem_remnants_before_insert(), public.rem_remnants_after_insert(),
                          public.rem_list_users(), public.rem_set_user_role(uuid, text), public.rem_update_settings(jsonb)
  to authenticated;

-- sync-cutlist Edge Function only (service_role key)
grant execute on function public.rem_apply_cutlist(jsonb), public.rem_record_sync_error(text)
  to service_role;

-- Live updates for the app
alter publication supabase_realtime add table public.rem_remnants;
alter publication supabase_realtime add table public.rem_cutlist_sync;


-- ============================================================
-- BOOTSTRAP: make yourself the first Admin (edit the email, then run)
-- ============================================================
-- insert into public.rem_user_roles (user_id, email, role)
-- select id, email, 'Admin' from auth.users where email = 'avery@elementcontract.com';
