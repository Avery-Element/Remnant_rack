# Remnant Rack

Tracking log for leftover panel material (TFL, HPL, plywood, acrylic). Sister app to the Shipping
Dashboard: same Supabase project, same shared accounts, same look, same Cloudflare Worker hosting.

## How it works

- A **Programmer** logs a remnant when they program it (material, finish, thickness, L × W, bin,
  **Source Program** = the cutlist FILE NAME). It starts as **Programmed – Not Cut**.
- Every 10 minutes (5 AM–7 PM Pacific) the `sync-cutlist` Edge Function reads the Daily Program
  Cutlist's **Current** tab. Any FILE NAME with a **Qty Ran** value counts as run; every
  Programmed – Not Cut remnant whose Source Program matches becomes **Available**. Admins can also
  press **Check cutlist now**.
- A **CNC Operator** ticks **Label** once the piece is labeled and in its bin, and marks it **Used**
  after running it.
- A **Programmer** **Reserves** a piece for a program (the program name is recorded) or releases it.
- A **Production Lead** (monthly audit) **Removes** pieces that can't be used, with a reason.
- Everything is searchable, filterable, sortable by any column, and has a **Need L × W** finder that
  highlights pieces that fit in either orientation. Every change is logged (⋯ on a row).

| Role | Can |
|---|---|
| Admin | everything, plus Users, Lists and the manual cutlist check |
| Programmer | log, edit, reserve, release, mark available by hand, mark used |
| CNC Operator | label, mark used, notes |
| Production Lead | everything a Programmer can, plus remove |
| View Only | read and search |

Permissions are enforced in the database (RLS + a column-guard trigger), not just hidden in the UI.
`npm run test:db` proves it: 34 checks across every role in an in-memory Postgres.

## Set up (one time)

1. **Database** — Supabase Dashboard → SQL Editor, run `supabase/migrations/001_rem_schema.sql`, then
   un-comment the BOOTSTRAP block at its end with your email to make yourself the first Admin.
   Then run `002_rem_schedules.sql` (uses the `ship_sync_key` vault secret Shipping already stores).
2. **Edge Function** — `npx supabase functions deploy sync-cutlist --project-ref rxibmtzsnlwxhapktkzt`.
   It uses the same `GOOGLE_SERVICE_ACCOUNT_JSON` secret as Shipping's sync. Share the
   **Daily Program Cutlist test** sheet with that service account's email as Viewer.
   (A different sheet or tab: update `cutlist_sheet_id` / `cutlist_range` in `rem_settings`.)
3. **Web app** — copy `.env.example` to `.env.local` with the values from Shipping's `.env.local`,
   then `npm install`, `npm run deploy` (`npx wrangler login` once per computer). Creates the
   Cloudflare Worker `remnant-rack`. In the Cloudflare dashboard add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` as **build** variables if you ever build there instead.
4. Sign in with your Stanley account → **Users** → give people roles.

## Development

- `npm run dev` — against the live database (needs `.env.local`).
- `npx vite --config stub/vite.stub.config.js` — the UI with a stub data layer, no database needed.
- `npm run test:db` — database tests (PGlite). `npm run test:sheet` — cutlist parser tests.

## Layout
```
src/            App.jsx (shell, auth routing) · auth.jsx + ui.jsx + index.css (copied from Shipping)
src/views/      RackView (rack + used/removed), UsersView, ListsView
supabase/       migrations/001, 002 · functions/sync-cutlist
tests/          db/remnants.test.mjs · sheet.test.mjs
```
