-- ============================================================
-- Remnant Rack — scheduled cutlist check (pg_cron + pg_net)
-- ============================================================
-- Run after 001. Reuses the vault secret the Shipping Dashboard stores for its sync job
-- (ship_sync_key = the project's publishable / anon key). If Shipping's 006 has not been run,
-- store it once:  select vault.create_secret('<publishable key>', 'ship_sync_key', 'sync jobs');
--
-- Job: rem-sync-cutlist, every 10 minutes, 5 AM–7 PM Pacific every day (the CNC runs run on
-- business days, but a check on a quiet day costs nothing). Safe to re-run.
-- ============================================================

create extension if not exists pg_net;

alter table public.rem_settings
  add column if not exists functions_url   text    not null default 'https://rxibmtzsnlwxhapktkzt.supabase.co/functions/v1',
  add column if not exists sync_start_hour integer not null default 5  check (sync_start_hour between 0 and 23),
  add column if not exists sync_end_hour   integer not null default 19 check (sync_end_hour between 1 and 24);

create or replace function public.rem_cron_sync_cutlist()
returns void language plpgsql security definer set search_path = public as $$
declare
  s       public.rem_settings%rowtype;
  v_local timestamp;
  v_key   text;
begin
  select * into s from public.rem_settings;
  v_local := now() at time zone s.time_zone;
  if extract(hour from v_local) < s.sync_start_hour or extract(hour from v_local) >= s.sync_end_hour then
    return;
  end if;

  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ship_sync_key';
  if v_key is null then
    perform public.rem_record_sync_error('Scheduled check skipped: vault secret ship_sync_key is missing');
    return;
  end if;

  perform net.http_post(
    url     := s.functions_url || '/sync-cutlist',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'apikey', v_key, 'Content-Type', 'application/json'),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

revoke execute on function public.rem_cron_sync_cutlist() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'rem-sync-cutlist';
select cron.schedule('rem-sync-cutlist', '*/10 * * * *', $$select public.rem_cron_sync_cutlist()$$);
