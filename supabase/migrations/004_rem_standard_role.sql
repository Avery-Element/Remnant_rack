-- ============================================================
-- Remnant Rack — merge Programmer + CNC Operator into "Standard"
-- ============================================================
-- Applied 2026-12-01. Roles are now: Admin · Standard · Production Lead · View Only.
--   Standard         log, edit, reserve / release, label, used / undo used, mark available by hand
--   Production Lead  everything Standard can, plus Remove (monthly audit)
-- Existing Programmer and CNC Operator rows become Standard.
-- ============================================================

alter table public.rem_user_roles drop constraint rem_user_roles_role_check;
update public.rem_user_roles set role = 'Standard' where role in ('Programmer', 'CNC Operator');
alter table public.rem_user_roles
  add constraint rem_user_roles_role_check check (role in ('Admin', 'Standard', 'Production Lead', 'View Only'));

-- Column guard: one rule set for every editing role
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

    if status_change then
      if new.status = 'Removed' and r not in ('Production Lead', 'Admin') then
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

create or replace function public.rem_remnants_before_insert()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    if public.rem_role() not in ('Standard', 'Production Lead', 'Admin') then
      raise exception 'Only Standard users, Production Leads and Admins can log remnants' using errcode = '42501';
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

drop policy "rem insert" on public.rem_remnants;
drop policy "rem update" on public.rem_remnants;
create policy "rem insert" on public.rem_remnants for insert to authenticated
  with check (public.rem_role() in ('Standard', 'Production Lead', 'Admin'));
create policy "rem update" on public.rem_remnants for update to authenticated
  using (public.rem_role() in ('Standard', 'Production Lead', 'Admin'))
  with check (public.rem_role() in ('Standard', 'Production Lead', 'Admin'));
