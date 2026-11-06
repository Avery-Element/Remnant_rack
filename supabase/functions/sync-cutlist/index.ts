// Supabase Edge Function: the 10-minute cutlist check for Remnant Rack.
//
// Reads the Daily Program Cutlist's "Current" tab, collects every FILE NAME with a Qty Ran, and
// calls rem_apply_cutlist(), which flips matching "Programmed - Not Cut" remnants to "Available".
//
// Invoked by: pg_cron every 10 min (002_rem_schedules.sql) and the app's "Check cutlist now" button.
//
// Secrets (Supabase Dashboard → Edge Functions → Secrets):
//   GOOGLE_SERVICE_ACCOUNT_JSON  the same service-account key the Shipping sync uses; share the
//                                cutlist sheet with its client_email as Viewer
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// Deploy:  npx supabase functions deploy sync-cutlist --project-ref <stanley project ref>

import { createClient } from 'npm:@supabase/supabase-js@2';
import { programsThatRan } from './sheet.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const b64url = (data: ArrayBuffer | string) =>
  btoa(typeof data === 'string' ? data : String.fromCharCode(...new Uint8Array(data)))
    .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

async function googleAccessToken(sa: { client_email: string; private_key: string }) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now, exp: now + 3600,
  }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), ch => ch.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claims}`));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claims}.${b64url(sig)}` }),
  });
  if (!res.ok) throw new Error(`Google token request failed: ${res.status} ${await res.text()}`);
  return (await res.json()).access_token as string;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  try {
    const sa = JSON.parse(Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON') ?? 'null');
    if (!sa?.client_email || !sa?.private_key) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON secret is missing');

    const { data: s, error: sErr } = await db.from('rem_settings').select('cutlist_sheet_id, cutlist_range').single();
    if (sErr) throw sErr;

    const token = await googleAccessToken(sa);
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${s.cutlist_sheet_id}/values/${encodeURIComponent(s.cutlist_range)}?valueRenderOption=FORMATTED_VALUE`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Sheets API ${res.status}: ${await res.text()}`);
    const rows = ((await res.json()).values ?? []) as unknown[][];

    const programs = programsThatRan(rows);
    const { data: flipped, error } = await db.rpc('rem_apply_cutlist', { p_programs: programs });
    if (error) throw error;

    return Response.json({ ok: true, programs_ran: programs.length, flipped, synced_at: new Date().toISOString() }, { headers: cors });
  } catch (e) {
    const msg = e instanceof Error ? e.message
      : typeof e === 'object' && e !== null ? Object.entries(e).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' | ')
      : String(e);
    const { error: logErr } = await db.rpc('rem_record_sync_error', { p_error: msg });
    if (logErr) console.error('could not record sync error:', logErr);
    return Response.json({ ok: false, error: msg }, { status: 500, headers: cors });
  }
});
