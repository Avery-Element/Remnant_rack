// Remnant Rack database tests: applies 001_rem_schema.sql in PGlite and exercises each role the way
// the app writes (direct table updates under RLS + the column-guard trigger, and the RPCs).
//   npm run test:db
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupSupabaseStubs, makeChecker, asUser } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { ok, done } = makeChecker();
const db = new PGlite();
await setupSupabaseStubs(db);

// Stubs for what the live project has and PGlite doesn't
await db.exec(`
  create publication supabase_realtime;
`);
let sql = fs.readFileSync(path.join(HERE, '../../supabase/migrations/001_rem_schema.sql'), 'utf8');
await db.exec(sql);
await db.exec(fs.readFileSync(path.join(HERE, '../../supabase/migrations/003_rem_undo_used.sql'), 'utf8'));

const users = {
  admin: { id: '00000000-0000-0000-0000-000000000001', email: 'admin@elementcontract.com' },
  prog:  { id: '00000000-0000-0000-0000-000000000002', email: 'tyler@elementcontract.com' },
  cnc:   { id: '00000000-0000-0000-0000-000000000003', email: 'cnc1@users.elementcontract.com' },
  lead:  { id: '00000000-0000-0000-0000-000000000004', email: 'lead@elementcontract.com' },
  view:  { id: '00000000-0000-0000-0000-000000000005', email: 'view@elementcontract.com' },
  none:  { id: '00000000-0000-0000-0000-000000000006', email: 'nobody@elementcontract.com' },
};
for (const u of Object.values(users)) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [u.id, u.email]);
await db.exec(`
  insert into public.rem_user_roles (user_id, email, role) values
    ('${users.admin.id}', '${users.admin.email}', 'Admin'),
    ('${users.prog.id}',  '${users.prog.email}',  'Programmer'),
    ('${users.cnc.id}',   '${users.cnc.email}',   'CNC Operator'),
    ('${users.lead.id}',  '${users.lead.email}',  'Production Lead'),
    ('${users.view.id}',  '${users.view.email}',  'View Only');
`);

const row = `insert into public.rem_remnants (material, finish, thickness, length_in, width_in, location, source_program)
             values ('TFL', 'L03 - White', 0.75, 45, 61, 'Rack A', '43409 A2') returning id, tag, status, created_by`;

// ── logging ──
let r = await asUser(db, users.prog, row);
ok(!r.error && r.rows[0].status === 'Programmed - Not Cut', 'Programmer logs a remnant; it starts Programmed - Not Cut', r.error);
ok(r.rows[0]?.tag === 'R-0001' && r.rows[0]?.created_by === users.prog.email, 'tag R-0001 and created_by from the JWT');
const id = r.rows[0].id;
r = await asUser(db, users.cnc, row);
ok(!!r.error, 'CNC Operator cannot log a remnant', r.rows);
r = await asUser(db, users.view, row);
ok(!!r.error, 'View Only cannot log a remnant');
r = await asUser(db, users.none, `select * from public.rem_remnants`);
ok(!r.error && r.rows.length === 0, 'an account with no role sees nothing');
r = await asUser(db, users.view, `select tag, sq_ft, days_on_hand from public.rem_board`);
ok(!r.error && r.rows.length === 1 && Number(r.rows[0].sq_ft) === 19.1, 'View Only reads the board view (sq ft computed)', r.error);

// ── cutlist check ──
r = await asUser(db, users.prog, `select public.rem_apply_cutlist('["43409 A2"]')`);
ok(!!r.error, 'authenticated users cannot call rem_apply_cutlist (service role only)');
await db.exec(`set role service_role`);
let n = (await db.query(`select public.rem_apply_cutlist('["43280", "  43409 a2 ", "43614 WS1"]') as n`)).rows[0].n;
await db.exec(`reset role`);
ok(n === 1, 'cutlist check flips the matching remnant (trimmed, case-insensitive)', n);
r = await db.query(`select status, available_at, cut_detected_at, status_by from public.rem_remnants where id = $1`, [id]);
ok(r.rows[0].status === 'Available' && r.rows[0].available_at && r.rows[0].cut_detected_at && r.rows[0].status_by === 'cutlist check', 'now Available, credited to the cutlist check');
r = await db.query(`select source, changed_by from public.rem_history where remnant_id = $1 and field_name = 'status' order by id desc limit 1`, [id]);
ok(r.rows[0].source === 'cutlist_sync', 'history row marked cutlist_sync');
await db.exec(`set role service_role`);
n = (await db.query(`select public.rem_apply_cutlist('["43409 A2"]') as n`)).rows[0].n;
await db.exec(`reset role`);
ok(n === 0, 'a second run does nothing (already Available)');
r = await db.query(`select programs_ran, flipped, last_error from public.rem_cutlist_sync`);
ok(r.rows[0].programs_ran === 1 && r.rows[0].flipped === 0 && r.rows[0].last_error === null, 'sync status row updated');

// ── CNC Operator ──
r = await asUser(db, users.cnc, `update public.rem_remnants set labeled = true where id = $1 returning labeled_by, labeled_at`, [id]);
ok(!r.error && r.rows[0].labeled_by === users.cnc.email && r.rows[0].labeled_at, 'CNC Operator marks labeled & binned', r.error);
r = await asUser(db, users.cnc, `update public.rem_remnants set location = 'Rack B' where id = $1`, [id]);
ok(!!r.error, 'CNC Operator cannot change the bin');
r = await asUser(db, users.cnc, `update public.rem_remnants set status = 'Reserved', reserved_for = 'x' where id = $1`, [id]);
ok(!!r.error, 'CNC Operator cannot reserve');

// ── Programmer reserve / release ──
r = await asUser(db, users.prog, `update public.rem_remnants set status = 'Reserved' where id = $1`, [id]);
ok(!!r.error && /program/.test(r.error), 'Reserve requires a program');
r = await asUser(db, users.prog, `update public.rem_remnants set status = 'Reserved', reserved_for = '43572 Top' where id = $1 returning status_by`, [id]);
ok(!r.error && r.rows[0].status_by === users.prog.email, 'Programmer reserves for a program', r.error);
r = await asUser(db, users.prog, `update public.rem_remnants set status = 'Removed', removal_reason = 'x' where id = $1`, [id]);
ok(!!r.error, 'Programmer cannot remove');
r = await asUser(db, users.view, `update public.rem_remnants set notes = 'hi' where id = $1`, [id]);
ok(!!r.error || r.affected === 0, 'View Only cannot write');

// ── CNC Operator marks Used ──
r = await asUser(db, users.cnc, `update public.rem_remnants set status = 'Used' where id = $1 returning reserved_for`, [id]);
ok(!r.error && r.rows[0].reserved_for === null, 'CNC Operator marks a Reserved piece Used; reserved_for clears', r.error);
r = await asUser(db, users.cnc, `update public.rem_remnants set status = 'Available' where id = $1 returning status`, [id]);
ok(!r.error && r.rows[0].status === 'Available', 'CNC Operator can undo Used (back to Available)', r.error);
r = await asUser(db, users.cnc, `update public.rem_remnants set status = 'Reserved', reserved_for = 'x' where id = $1`, [id]);
ok(!!r.error, 'CNC Operator still cannot reserve');
r = await asUser(db, users.cnc, `update public.rem_remnants set status = 'Used' where id = $1 returning status`, [id]);
ok(!r.error && r.rows[0].status === 'Used', 'CNC Operator marks it Used again', r.error);

// ── Production Lead remove ──
r = await asUser(db, users.lead, row.replace("'43409 A2'", "'43508 Parsons'"));
const id2 = r.rows[0].id;
r = await asUser(db, users.lead, `update public.rem_remnants set status = 'Removed' where id = $1`, [id2]);
ok(!!r.error && /reason/.test(r.error), 'Remove requires a reason');
r = await asUser(db, users.lead, `update public.rem_remnants set status = 'Removed', removal_reason = 'no backlog in Noce' where id = $1 returning status`, [id2]);
ok(!r.error && r.rows[0].status === 'Removed', 'Production Lead removes with a reason', r.error);
r = await asUser(db, users.lead, `delete from public.rem_remnants where id = $1`, [id2]);
ok(r.affected === 0, 'Production Lead cannot delete rows');
r = await asUser(db, users.admin, `delete from public.rem_remnants where id = $1`, [id2]);
ok(!r.error && r.affected === 1, 'Admin can delete', r.error);

// ── read-only bookkeeping ──
r = await asUser(db, users.admin, `update public.rem_remnants set tag = 'R-9999' where id = $1`, [id]);
ok(!!r.error, 'tag is read-only even for Admin');

// ── users & settings RPCs ──
r = await asUser(db, users.prog, `select * from public.rem_list_users()`);
ok(!!r.error, 'Programmer cannot list users');
r = await asUser(db, users.admin, `select * from public.rem_list_users()`);
ok(!r.error && r.rows.length === 6, 'Admin lists every account', r.error);
r = await asUser(db, users.admin, `select public.rem_set_user_role('${users.none.id}', 'CNC Operator')`);
ok(!r.error, 'Admin assigns a role', r.error);
r = await asUser(db, users.admin, `select public.rem_set_user_role('${users.admin.id}', null)`);
ok(!!r.error, 'Admin cannot remove their own access');
r = await asUser(db, users.admin, `select public.rem_update_settings('{"locations": ["Rack A", "Rack B"], "aging_days": 60}')`);
ok(!r.error, 'Admin updates lists', r.error);
r = await asUser(db, users.view, `select locations, aging_days, materials from public.rem_settings`);
ok(!r.error && r.rows[0].locations.length === 2 && r.rows[0].aging_days === 60 && r.rows[0].materials.length === 5, 'lists saved; untouched lists kept');
r = await asUser(db, users.prog, `select public.rem_update_settings('{"aging_days": 1}')`);
ok(!!r.error, 'Programmer cannot change settings');
r = await asUser(db, users.prog, `select public.rem_my_role() as r`);
ok(r.rows?.[0]?.r === 'Programmer', 'rem_my_role() returns the role');

done();
