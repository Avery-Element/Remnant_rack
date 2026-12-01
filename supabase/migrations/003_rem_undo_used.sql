-- ============================================================
-- Remnant Rack — status is a dropdown; "Used" can be undone
-- ============================================================
-- Applied 2026-12-01. Only the column-guard trigger changes:
--   CNC Operator may now also move a Used piece back to Available (undo an accidental "Used").
--   Programmers, Production Leads and Admins could already move between any statuses.
-- ============================================================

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
      -- Label and Store, Update the Log: labeled flag, Used / undo Used, notes; nothing else moves
      if (to_jsonb(new) - array['labeled', 'labeled_by', 'labeled_at', 'status', 'status_by', 'status_at', 'notes', 'updated_at', 'last_modified_by'])
         is distinct from
         (to_jsonb(old) - array['labeled', 'labeled_by', 'labeled_at', 'status', 'status_by', 'status_at', 'notes', 'updated_at', 'last_modified_by']) then
        raise exception 'CNC Operators can mark a remnant labeled or used, and add notes' using errcode = '42501';
      end if;
      if status_change and not (
           (new.status = 'Used' and old.status in ('Available', 'Reserved'))
        or (new.status = 'Available' and old.status = 'Used')
      ) then
        raise exception 'CNC Operators can mark an Available or Reserved remnant as Used, or put a Used one back to Available' using errcode = '42501';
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
