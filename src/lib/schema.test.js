// Runs supabase/schema.sql on a real in-memory Postgres (PGlite) and tests the
// server-side rules: PIN login, forced change, lockout, pricing, edit/delete audit.
import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'node:fs';

let db;
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const call = async (fn, args = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  const r = await one(`select public.${fn}(${ph}) as r`, args);
  return r.r;
};

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  // Minimal stand-ins for Supabase roles/schemas
  await db.exec(`
    create schema if not exists extensions;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
    end $$;
    create extension if not exists pgcrypto with schema extensions;
  `);
  let sql = fs.readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');
  sql = sql.replace(/create extension if not exists pgcrypto with schema extensions;/, '');
  await db.exec(sql);
});

describe('login and PIN rules', () => {
  it('rejects a wrong PIN and counts attempts', async () => {
    const r = await call('login', ['staff', '1234']);
    expect(r.ok).toBe(false);
    expect(r.attempts_left).toBe(4);
  });

  it('default 0000 logs in but forces a change', async () => {
    const r = await call('login', ['staff', '0000']);
    expect(r.ok).toBe(true);
    expect(r.must_change).toBe(true);
    expect(r.token).toHaveLength(64);
  });

  it('refuses 0000 and non-4-digit PINs as the new PIN', async () => {
    const { token } = await call('login', ['staff', '0000']);
    await expect(call('change_own_pin', [token, '0000'])).rejects.toThrow(/PIN_DEFAULT/);
    await expect(call('change_own_pin', [token, '12'])).rejects.toThrow(/PIN_FORMAT/);
    await expect(call('change_own_pin', [token, 'abcd'])).rejects.toThrow(/PIN_FORMAT/);
  });

  it('after a valid change, old PIN fails and new PIN works without a forced change', async () => {
    const { token } = await call('login', ['staff', '0000']);
    await call('change_own_pin', [token, '4821']);
    const old = await call('login', ['staff', '0000']);
    expect(old.ok).toBe(false);
    const nu = await call('login', ['staff', '4821']);
    expect(nu.ok).toBe(true);
    expect(nu.must_change).toBe(false);
  });

  it('locks for 5 minutes after 5 wrong attempts, even for the right PIN', async () => {
    for (let i = 0; i < 4; i++) await call('login', ['staff', '9999']);
    const fifth = await call('login', ['staff', '9999']);
    expect(fifth.ok).toBe(false);
    expect(fifth.locked_seconds).toBe(300);
    const right = await call('login', ['staff', '4821']);
    expect(right.ok).toBe(false);
    expect(right.locked_seconds).toBeGreaterThan(290);
    await db.exec(`update settings set staff_locked_until = null where id = 1`);
  });

  it('PINs are stored hashed, never plain', async () => {
    const s = await one('select staff_pin_hash, admin_pin_hash from settings');
    expect(s.staff_pin_hash).toMatch(/^\$2[aby]\$/);
    expect(s.admin_pin_hash).toMatch(/^\$2[aby]\$/);
    expect(s.admin_pin_hash).not.toContain('0000');
  });

  it('admin has its own PIN, forced change, and staff token cannot use admin functions', async () => {
    const staff = await call('login', ['staff', '4821']);
    await expect(call('admin_audit', [staff.token, 10])).rejects.toThrow(/ADMIN_ONLY/);
    const adm = await call('login', ['admin', '0000']);
    expect(adm.must_change).toBe(true);
    await expect(call('change_own_pin', [adm.token, '0000'])).rejects.toThrow(/PIN_DEFAULT/);
    await call('change_own_pin', [adm.token, '7310']);
    const again = await call('login', ['admin', '7310']);
    expect(again.ok).toBe(true);
    expect(again.must_change).toBe(false);
  });

  it('calls without a valid session are refused', async () => {
    await expect(call('add_entry', ['nope', 'print', 1, null, 0, null])).rejects.toThrow(/SESSION_EXPIRED/);
  });
});

describe('entries and pricing on the server', () => {
  let token;
  beforeAll(async () => { token = (await call('login', ['staff', '4821'])).token; });

  it('prices match the brief', async () => {
    const prints = [[1, 100], [2, 150], [3, 250], [4, 300], [5, 400]];
    for (const [qty, price] of prints) {
      const e = await call('add_entry', [token, 'print', qty, null, 0, null]);
      expect(Number(e.calculated_price)).toBe(price);
      expect(Number(e.final_price)).toBe(price);
      expect(e.adjusted).toBe(false);
    }
    const copies = [[1, 50], [2, 100], [3, 100], [4, 150], [5, 200], [6, 200], [7, 250]];
    for (const [qty, price] of copies) {
      const e = await call('add_entry', [token, 'photocopy', qty, null, 0, null]);
      expect(Number(e.calculated_price)).toBe(price);
    }
  });

  it('override is saved and marked Adjusted, original calculated price kept; waste optional', async () => {
    const e = await call('add_entry', [token, 'print', 3, 200, 2, 'staff discount']);
    expect(Number(e.calculated_price)).toBe(250);
    expect(Number(e.final_price)).toBe(200);
    expect(e.adjusted).toBe(true);
    expect(e.waste_sheets).toBe(2);
    expect(e.note).toBe('staff discount');
    const w = await call('add_entry', [token, 'photocopy', 2, null, null, '']);
    expect(w.waste_sheets).toBe(0);
    expect(w.note).toBeNull();
  });

  it('edit marks Edited, recalculates on quantity change, and writes an audit row', async () => {
    const e = await call('add_entry', [token, 'photocopy', 3, null, 0, null]);
    const u = await call('update_entry', [token, e.id, 6, null, 1, 'fixed', false]);
    expect(Number(u.calculated_price)).toBe(200);
    expect(u.edited).toBe(true);
    const a = await one(`select * from audit_log where entry_id = $1 and action = 'edit'`, [e.id]);
    expect(a.before.quantity).toBe(3);
    expect(a.after.quantity).toBe(6);
  });

  it('delete removes the row and keeps a copy in the audit trail', async () => {
    const e = await call('add_entry', [token, 'print', 2, null, 0, null]);
    await call('delete_entry', [token, e.id]);
    expect(await q('select 1 from entries where id = $1', [e.id])).toHaveLength(0);
    const a = await one(`select * from audit_log where entry_id = $1 and action = 'delete'`, [e.id]);
    expect(a.before.quantity).toBe(2);
  });

  it('payment mode: defaults to cash, accepts transfer, rejects anything else', async () => {
    const a = await call('add_entry', [token, 'print', 1, null, 0, null]);
    expect(a.payment_mode).toBe('cash');
    const b = await call('add_entry', [token, 'photocopy', 3, null, 0, null, 'transfer']);
    expect(b.payment_mode).toBe('transfer');
    await expect(call('add_entry', [token, 'print', 1, null, 0, null, 'cheque'])).rejects.toThrow(/BAD_PAYMENT/);
  });

  it('payment mode can be corrected in an edit, is audited, and is kept when not supplied', async () => {
    const e = await call('add_entry', [token, 'print', 2, null, 0, null, 'cash']);
    const u = await call('update_entry', [token, e.id, 2, null, 0, null, false, 'transfer']);
    expect(u.payment_mode).toBe('transfer');
    const a = await one(`select * from audit_log where entry_id = $1 and action = 'edit'`, [e.id]);
    expect(a.before.payment_mode).toBe('cash');
    expect(a.after.payment_mode).toBe('transfer');
    const keep = await call('update_entry', [token, e.id, 2, null, 1, 'x', false, null]);
    expect(keep.payment_mode).toBe('transfer');
    await expect(call('update_entry', [token, e.id, 2, null, 0, null, false, 'bitcoin'])).rejects.toThrow(/BAD_PAYMENT/);
  });

  it('lists a date range, filtered by type', async () => {
    const from = new Date(Date.now() - 86400000).toISOString();
    const to = new Date(Date.now() + 86400000).toISOString();
    const all = await q('select * from public.list_entries($1,$2,$3,null)', [token, from, to]);
    const prints = await q('select * from public.list_entries($1,$2,$3,$4)', [token, from, to, 'print']);
    expect(all.length).toBeGreaterThan(prints.length);
    expect(prints.every((r) => r.type === 'print')).toBe(true);
  });
});

describe('rates and admin', () => {
  it('rate change needs the admin PIN, applies to new entries only', async () => {
    const staff = (await call('login', ['staff', '4821'])).token;
    const before = await call('add_entry', [staff, 'print', 2, null, 0, null]);
    await expect(call('set_rates', [staff, '1111', 200, 120, 120, 60])).rejects.toThrow(/ADMIN_PIN_WRONG/);
    await call('set_rates', [staff, '7310', 200, 120, 120, 60]);
    const after = await call('add_entry', [staff, 'print', 3, null, 0, null]);
    expect(Number(after.calculated_price)).toBe(320);
    const old = await one('select final_price from entries where id = $1', [before.id]);
    expect(Number(old.final_price)).toBe(150);
    await call('set_rates', [staff, '7310', 150, 100, 100, 50]);
  });

  it('admin can reset a staff PIN to a temporary one; next login forces a change again', async () => {
    const adm = (await call('login', ['admin', '7310'])).token;
    const list = await q('select * from public.admin_list_staff($1)', [adm]);
    const legacy = list.find((x) => x.name === 'Staff');
    await expect(call('admin_reset_staff_pin', [adm, legacy.id, '0000'])).rejects.toThrow(/PIN_DEFAULT/);
    await call('admin_reset_staff_pin', [adm, legacy.id, '5566']);
    const r = await call('login', ['staff', '5566']);
    expect(r.ok).toBe(true);
    expect(r.must_change).toBe(true);
    await call('change_own_pin', [r.token, '4821']);
  });

  it('audit trail, export and restore work', async () => {
    const adm = (await call('login', ['admin', '7310'])).token;
    const audit = await q('select * from public.admin_audit($1, 50)', [adm]);
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['edit', 'delete', 'pin_reset', 'rates_change']));
    const dump = await call('admin_export_all', [adm]);
    expect(dump.entries.length).toBeGreaterThan(5);
    const victim = dump.entries[0];
    await db.query('delete from entries where id = $1', [victim.id]);
    const res = await call('admin_restore', [adm, dump]);
    expect(res.entries_added).toBe(1);
  });

  it('restore keeps payment mode; an old backup without it restores as cash', async () => {
    const adm = (await call('login', ['admin', '7310'])).token;
    const staff = (await call('login', ['staff', '4821'])).token;
    const t = await call('add_entry', [staff, 'print', 2, null, 0, null, 'transfer']);
    const dump = await call('admin_export_all', [adm]);
    const mine = dump.entries.find((x) => x.id === t.id);
    expect(mine.payment_mode).toBe('transfer');
    await db.query('delete from entries where id = $1', [t.id]);
    await call('admin_restore', [adm, dump]);
    expect((await one('select payment_mode from entries where id = $1', [t.id])).payment_mode).toBe('transfer');
    // old-format backup row (no payment_mode key)
    const { payment_mode, ...old } = mine;
    const oldId = '00000000-0000-4000-8000-000000000001';
    await call('admin_restore', [adm, { entries: [{ ...old, id: oldId }] }]);
    expect((await one('select payment_mode from entries where id = $1', [oldId])).payment_mode).toBe('cash');
  });

  it('daily backup is created once per day', async () => {
    const staff = (await call('login', ['staff', '4821'])).token;
    const a = await call('ensure_daily_backup', [staff]);
    const b = await call('ensure_daily_backup', [staff]);
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
  });

  it('anon role cannot read tables directly', async () => {
    await db.exec('set role anon');
    await expect(db.query('select * from settings')).rejects.toThrow();
    await expect(db.query('select * from entries')).rejects.toThrow();
    await db.exec('reset role');
  });
});

describe('named staff', () => {
  let adm;
  beforeAll(async () => { adm = (await call('login', ['admin', '7310'])).token; });

  it('the old shared staff PIN was carried over as a staff member called Staff', async () => {
    const r = await call('login', ['staff', '4821']);
    expect(r.ok).toBe(true);
    expect(r.staff_name).toBe('Staff');
    expect(r.must_change).toBe(false);
  });

  it('only the admin can add staff, with a valid temporary PIN', async () => {
    const st = (await call('login', ['staff', '4821'])).token;
    await expect(call('admin_add_staff', [st, 'Ada', '1357'])).rejects.toThrow(/ADMIN_ONLY/);
    await expect(call('admin_add_staff', [adm, 'Ada', '0000'])).rejects.toThrow(/PIN_DEFAULT/);
    await expect(call('admin_add_staff', [adm, 'Ada', '12'])).rejects.toThrow(/PIN_FORMAT/);
    await expect(call('admin_add_staff', [adm, '   ', '1357'])).rejects.toThrow(/BAD_NAME/);
    await expect(call('admin_add_staff', [adm, 'Ada', '4821'])).rejects.toThrow(/PIN_TAKEN/);
    const r = await call('admin_add_staff', [adm, 'Ada Okafor', '1357']);
    expect(r.ok).toBe(true);
    await expect(call('admin_add_staff', [adm, 'ada okafor', '2468'])).rejects.toThrow(/NAME_TAKEN/);
  });

  it('a new staff member logs in with their own PIN, sees their name and is forced to change it', async () => {
    const r = await call('login', ['staff', '1357']);
    expect(r.ok).toBe(true);
    expect(r.staff_name).toBe('Ada Okafor');
    expect(r.must_change).toBe(true);
    await expect(call('change_own_pin', [r.token, '0000'])).rejects.toThrow(/PIN_DEFAULT/);
    await expect(call('change_own_pin', [r.token, '4821'])).rejects.toThrow(/PIN_TAKEN/);
    await call('change_own_pin', [r.token, '2468']);
    expect((await call('login', ['staff', '1357'])).ok).toBe(false);
    const again = await call('login', ['staff', '2468']);
    expect(again.ok).toBe(true);
    expect(again.must_change).toBe(false);
    expect((await call('whoami', [again.token])).staff_name).toBe('Ada Okafor');
  });

  it('every entry records who logged it, and the name survives a rename or removal', async () => {
    const ada = (await call('login', ['staff', '2468'])).token;
    const bola = (await call('admin_add_staff', [adm, 'Bola', '9753'])).id;
    const e1 = await call('add_entry', [ada, 'print', 3, null, 0, null, 'cash']);
    expect(e1.staff_name).toBe('Ada Okafor');
    const bt = (await call('login', ['staff', '9753'])).token;
    await call('change_own_pin', [bt, '1122']);
    const e2 = await call('add_entry', [bt, 'photocopy', 3, null, 0, null, 'transfer']);
    expect(e2.staff_name).toBe('Bola');
    await call('admin_rename_staff', [adm, bola, 'Bola Ade']);
    expect((await one('select staff_name from entries where id = $1', [e2.id])).staff_name).toBe('Bola');
    expect((await call('whoami', [bt])).staff_name).toBe('Bola Ade');
    await call('admin_set_staff_active', [adm, bola, false]);
    expect((await call('login', ['staff', '1122'])).ok).toBe(false);
    await expect(call('add_entry', [bt, 'print', 1, null, 0, null, 'cash'])).rejects.toThrow(/SESSION_EXPIRED/);
    expect((await one('select staff_name from entries where id = $1', [e2.id])).staff_name).toBe('Bola');
    // a removed person's PIN can be reused and they can be restored
    await call('admin_add_staff', [adm, 'Chika', '1122']);
    await expect(call('admin_set_staff_active', [adm, bola, true])).resolves.toBeTruthy();
  });

  it('listing shows entry counts; reset needs the admin and a free temporary PIN', async () => {
    const list = await q('select * from public.admin_list_staff($1)', [adm]);
    const ada = list.find((x) => x.name === 'Ada Okafor');
    expect(Number(ada.entry_count)).toBe(1);
    const st = (await call('login', ['staff', '4821'])).token;
    await expect(call('admin_reset_staff_pin', [st, ada.id, '3344'])).rejects.toThrow(/ADMIN_ONLY/);
    await expect(call('admin_reset_staff_pin', [adm, ada.id, '4821'])).rejects.toThrow(/PIN_TAKEN/);
    await call('admin_reset_staff_pin', [adm, ada.id, '3344']);
    const r = await call('login', ['staff', '3344']);
    expect(r.must_change).toBe(true);
    expect(r.staff_name).toBe('Ada Okafor');
  });

  it('staff changes are in the audit trail and PIN hashes are never exposed', async () => {
    const audit = await q('select * from public.admin_audit($1, 100)', [adm]);
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['staff_add', 'staff_rename', 'staff_remove', 'pin_reset']));
    const list = await q('select * from public.admin_list_staff($1)', [adm]);
    expect(JSON.stringify(list)).not.toMatch(/\$2[aby]\$/);
    await db.exec('set role anon');
    await expect(db.query('select * from staff')).rejects.toThrow();
    await db.exec('reset role');
  });

  it('restoring a backup keeps who logged each entry', async () => {
    const dump = await call('admin_export_all', [adm]);
    const mine = dump.entries.find((x) => x.staff_name === 'Ada Okafor');
    await db.query('delete from entries where id = $1', [mine.id]);
    await call('admin_restore', [adm, dump]);
    expect((await one('select staff_name from entries where id = $1', [mine.id])).staff_name).toBe('Ada Okafor');
  });
});

describe('expenses, handover and combined entries', () => {
  let tok, adm;
  const today = async () => (await one(`select (now() at time zone 'Africa/Lagos')::date::text as d`)).d;
  beforeAll(async () => {
    tok = (await call('login', ['staff', '4821'])).token;
    adm = (await call('login', ['admin', '7310'])).token;
  });

  it('adds an expense (today by default, or an earlier day) and rejects bad input', async () => {
    const d = await today();
    const x = await call('add_expense', [tok, 500, '  Toner  ', 'cash', null]);
    expect(Number(x.amount)).toBe(500);
    expect(x.description).toBe('Toner');
    expect(x.expense_date).toBe(d);
    expect(x.staff_name).toBe('Staff');
    const old = await call('add_expense', [tok, 200, 'Stapler pins', 'transfer', '2020-01-05']);
    expect(old.expense_date).toBe('2020-01-05');
    await expect(call('add_expense', [tok, 0, 'x', 'cash', null])).rejects.toThrow(/BAD_AMOUNT/);
    await expect(call('add_expense', [tok, 10, '   ', 'cash', null])).rejects.toThrow(/BAD_DESC/);
    await expect(call('add_expense', [tok, 10, 'x', 'cheque', null])).rejects.toThrow(/BAD_PAYMENT/);
    await expect(call('add_expense', [tok, 10, 'x', 'cash', '2999-01-01'])).rejects.toThrow(/BAD_DATE/);
    await expect(call('add_expense', ['nope', 10, 'x', 'cash', null])).rejects.toThrow(/SESSION_EXPIRED/);
  });

  it('lists expenses by the day they were made', async () => {
    const rows = await q('select * from public.list_expenses($1, $2, $3)', [tok, '2020-01-01', '2020-01-31']);
    expect(rows).toHaveLength(1);
    expect(rows[0].description).toBe('Stapler pins');
  });

  it('available balance = collected minus expenses; handover clears it without deleting anything', async () => {
    const d = await today();
    await call('add_entry', [tok, 'print', 2, null, 0, null, 'cash']);       // 150
    const before = await call('balance_summary', [tok]);
    const gross = Number(before.collected_cash) + Number(before.collected_transfer);
    const spent = Number(before.expense_cash) + Number(before.expense_transfer);
    expect(gross).toBeGreaterThanOrEqual(150);
    expect(spent).toBeGreaterThanOrEqual(700);
    const prev = await call('handover_preview', [tok, '2020-01-01', d]);
    expect(Number(prev.collected_cash) + Number(prev.collected_transfer)).toBe(gross);

    await expect(call('create_handover', [tok, d, '2999-01-01', null])).rejects.toThrow(/BAD_RANGE/);
    await expect(call('create_handover', [tok, d, '2020-01-01', null])).rejects.toThrow(/BAD_RANGE/);
    const h = await call('create_handover', [tok, '2020-01-01', d, 'Week 1']);
    expect(Number(h.amount)).toBe(gross - spent);
    expect(Number(h.cash) + Number(h.transfer)).toBe(gross - spent);
    expect(h.note).toBe('Week 1');
    expect(h.staff_name).toBe('Staff');

    const after = await call('balance_summary', [tok]);
    expect(Number(after.collected_cash) + Number(after.collected_transfer) + Number(after.expense_cash) + Number(after.expense_transfer)).toBe(0);
    expect(after.since).toBeNull();
    // records are still there, just stamped
    expect(Number((await one('select count(*) as n from entries where handover_id = $1', [h.id])).n)).toBe(Number(h.entry_count));
    await expect(call('create_handover', [tok, '2020-01-01', d, null])).rejects.toThrow(/NOTHING_TO_HAND_OVER/);

    // a new entry afterwards is available again
    await call('add_entry', [tok, 'photocopy', 3, null, 0, null, 'transfer']);
    const again = await call('balance_summary', [tok]);
    expect(Number(again.collected_transfer)).toBe(100);
  });

  it('handed-over entries and expenses are locked; only the admin can undo a handover', async () => {
    const h = (await q('select * from public.list_handovers($1, 5)', [tok]))[0];
    const e = await one('select id from entries where handover_id = $1 limit 1', [h.id]);
    const x = await one('select id from expenses where handover_id = $1 limit 1', [h.id]);
    await expect(call('delete_entry', [tok, e.id])).rejects.toThrow(/HANDED_OVER_LOCKED/);
    await expect(call('update_entry', [tok, e.id, 5, null, 0, null, false, null])).rejects.toThrow(/HANDED_OVER_LOCKED/);
    await expect(call('delete_expense', [tok, x.id])).rejects.toThrow(/HANDED_OVER_LOCKED/);
    await expect(call('admin_undo_handover', [tok, h.id])).rejects.toThrow(/ADMIN_ONLY/);
    await call('admin_undo_handover', [adm, h.id]);
    const back = await call('balance_summary', [tok]);
    expect(Number(back.collected_cash) + Number(back.collected_transfer)).toBeGreaterThan(0);
    await call('delete_expense', [tok, x.id]);          // free again, so it can be deleted (and is audited)
    const audit = await q('select * from public.admin_audit($1, 200)', [adm]);
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['handover', 'handover_undo', 'expense_delete']));
  });

  it('printing and photocopy for one customer save together, or not at all', async () => {
    const r = await call('add_entries', [tok, JSON.stringify([
      { type: 'print', quantity: 3, final_price: null, waste: 1 },
      { type: 'photocopy', quantity: 4, final_price: 150, waste: 0 },
    ]), 'cash', 'Combined job']);
    expect(r).toHaveLength(2);
    expect(r[0].type).toBe('print');
    expect(Number(r[0].final_price)).toBe(250);
    expect(r[0].waste_sheets).toBe(1);
    expect(r[1].type).toBe('photocopy');
    expect(Number(r[1].final_price)).toBe(150);
    expect(r[1].note).toBe('Combined job');
    const n0 = Number((await one('select count(*) as n from entries')).n);
    await expect(call('add_entries', [tok, JSON.stringify([
      { type: 'print', quantity: 2 }, { type: 'photocopy', quantity: 0 }]), 'cash', null])).rejects.toThrow(/BAD_QTY/);
    expect(Number((await one('select count(*) as n from entries')).n)).toBe(n0);
    await expect(call('add_entries', [tok, '[]', 'cash', null])).rejects.toThrow(/BAD_ITEMS/);
  });

  it('backup export and restore keep expenses and handovers', async () => {
    const d = await today();
    await call('add_expense', [tok, 90, 'Tape', 'cash', null]);
    const h = await call('create_handover', [tok, d, d, null]);
    const dump = await call('admin_export_all', [adm]);
    expect(dump.expenses.length).toBeGreaterThan(0);
    expect(dump.handovers.some((x) => x.id === h.id)).toBe(true);
    await db.exec('delete from entries; delete from expenses; delete from handovers');   // lose everything, then restore
    const r = await call('admin_restore', [adm, dump]);
    expect(r.expenses_added).toBe(dump.expenses.length);
    expect(r.entries_added).toBe(dump.entries.length);
    expect(Number((await one('select count(*) as n from handovers')).n)).toBe(dump.handovers.length);
    const stamped = await one('select count(*) as n from entries where handover_id = $1', [h.id]);
    expect(Number(stamped.n)).toBe(Number(h.entry_count));
    const old = { entries: dump.entries.map(({ handover_id, ...rest }) => rest) };   // an old-format backup still restores
    await expect(call('admin_restore', [adm, old])).resolves.toMatchObject({ ok: true });
  });

  it('new tables are closed to the anon role', async () => {
    await db.exec('set role anon');
    await expect(db.query('select * from expenses')).rejects.toThrow();
    await expect(db.query('select * from handovers')).rejects.toThrow();
    await db.exec('reset role');
  });
});

describe('pending jobs (paid in advance)', () => {
  let tok, adm;
  beforeAll(async () => {
    tok = (await call('login', ['staff', '4821'])).token;
    adm = (await call('login', ['admin', '7310'])).token;
  });
  const entryCount = async () => Number((await one('select count(*) as n from entries')).n);
  let job;

  it('saves a job as pending without touching entries or the balance', async () => {
    const n0 = await entryCount();
    const b0 = await call('balance_summary', [tok]);
    job = await call('add_pending', [tok, '  Chidi  ', 20, 1000, 10, 300, 'transfer', 'Project']);
    expect(job.customer_name).toBe('Chidi');
    expect(job.status).toBe('pending');
    expect(job.received_by).toBe('Staff');
    expect(await entryCount()).toBe(n0);
    const b1 = await call('balance_summary', [tok]);
    expect(b1.collected_transfer).toEqual(b0.collected_transfer);   // held money is NOT in the balance
    const s = await call('pending_summary', [tok]);
    expect(Number(s.count)).toBe(1);
    expect(Number(s.held_transfer)).toBe(1300);
    expect(Number(s.held_cash)).toBe(0);
  });

  it('rejects bad input', async () => {
    await expect(call('add_pending', [tok, ' ', 1, 100, 0, 0, 'cash', null])).rejects.toThrow(/BAD_CUSTOMER/);
    await expect(call('add_pending', [tok, 'A', 0, 0, 0, 0, 'cash', null])).rejects.toThrow(/BAD_ITEMS/);
    await expect(call('add_pending', [tok, 'A', 2, 0, 0, 0, 'cash', null])).rejects.toThrow(/BAD_AMOUNT/);
    await expect(call('add_pending', [tok, 'A', 2, 150, 0, 0, 'cheque', null])).rejects.toThrow(/BAD_PAYMENT/);
    await expect(call('add_pending', ['nope', 'A', 2, 150, 0, 0, 'cash', null])).rejects.toThrow(/SESSION_EXPIRED/);
  });

  it('lists pending jobs oldest first', async () => {
    await call('add_pending', [tok, 'Ada', 4, 200, 0, 0, 'cash', null]);
    const rows = await q('select * from public.list_pending($1, $2)', [tok, 'pending']);
    expect(rows.map((r) => r.customer_name)).toEqual(['Chidi', 'Ada']);
  });

  it('marking done creates normal entries with the paid amounts and clears the held money', async () => {
    const b0 = await call('balance_summary', [tok]);
    const r = await call('complete_pending', [tok, job.id, 2, 1]);
    expect(r.entries).toHaveLength(2);
    expect(r.entries[0].type).toBe('print');
    expect(Number(r.entries[0].final_price)).toBe(1000);
    expect(r.entries[0].waste_sheets).toBe(2);
    expect(r.entries[1].type).toBe('photocopy');
    expect(Number(r.entries[1].final_price)).toBe(300);
    expect(r.entries[0].payment_mode).toBe('transfer');
    expect(r.entries[0].note).toContain('Chidi');
    const b1 = await call('balance_summary', [tok]);
    expect(Number(b1.collected_transfer) - Number(b0.collected_transfer)).toBe(1300);   // now reflected
    const s = await call('pending_summary', [tok]);
    expect(Number(s.count)).toBe(1);
    expect(Number(s.held_transfer)).toBe(0);
    const done = await q('select * from public.list_pending($1, $2)', [tok, 'done']);
    expect(done[0].status).toBe('done');
    expect(done[0].completed_by).toBe('Staff');
    expect(done[0].entry_ids).toHaveLength(2);
    await expect(call('complete_pending', [tok, job.id, 0, 0])).rejects.toThrow(/NOT_PENDING/);
  });

  it('staff can cancel a pending job (reason required): no entry is created and it is audited', async () => {
    const ada = (await q('select * from public.list_pending($1, $2)', [tok, 'pending']))[0];
    const n0 = await entryCount();
    const b0 = await call('balance_summary', [tok]);
    await expect(call('cancel_pending', [tok, ada.id, ' '])).rejects.toThrow(/BAD_REASON/);
    await expect(call('cancel_pending', ['nope', ada.id, 'refund'])).rejects.toThrow(/SESSION_EXPIRED/);
    await call('cancel_pending', [tok, ada.id, 'Customer took money back']);
    expect(await entryCount()).toBe(n0);                                   // cancelling never creates entries
    const b1 = await call('balance_summary', [tok]);
    expect(b1.collected_cash).toEqual(b0.collected_cash);                  // and never touches the balance
    expect(Number((await call('pending_summary', [tok])).count)).toBe(0); // no longer held
    await expect(call('complete_pending', [tok, ada.id, 0, 0])).rejects.toThrow(/NOT_PENDING/);
    await expect(call('cancel_pending', [tok, ada.id, 'again please'])).rejects.toThrow(/NOT_PENDING/);
    const row = (await q('select * from public.list_pending($1, $2)', [tok, 'cancelled']))[0];
    expect(row.cancelled_by).toBe('Staff');
    expect(row.cancel_reason).toBe('Customer took money back');
    const audit = await q('select * from public.admin_audit($1, 200)', [adm]);
    const a = audit.find((x) => x.action === 'pending_cancel');
    expect(a.before.customer_name).toBe('Ada');
    expect(a.after.reason).toBe('Customer took money back');
    expect(a.after.by).toBe('Staff');
  });

  it('the admin can cancel too', async () => {
    const j = await call('add_pending', [tok, 'Tunde', 2, 150, 0, 0, 'cash', null]);
    await call('cancel_pending', [adm, j.id, 'Wrong amount taken']);
    const row = await one('select status from pending_jobs where id = $1', [j.id]);
    expect(row.status).toBe('cancelled');
  });

  it('backups keep pending jobs and restore brings them back', async () => {
    const held = await call('add_pending', [tok, 'Zainab', 3, 200, 0, 0, 'cash', null]);
    const dump = await call('admin_export_all', [adm]);
    expect(dump.pending_jobs.some((j) => j.id === held.id)).toBe(true);
    await db.exec('delete from pending_jobs');
    const r = await call('admin_restore', [adm, dump]);
    expect(r.pending_added).toBe(dump.pending_jobs.length);
    const back = await one('select * from pending_jobs where id = $1', [held.id]);
    expect(back.status).toBe('pending');
    const doneBack = await one(`select entry_ids from pending_jobs where customer_name = 'Chidi'`);
    expect(doneBack.entry_ids).toHaveLength(2);
  });

  it('the table is closed to the anon role', async () => {
    await db.exec('set role anon');
    await expect(db.query('select * from pending_jobs')).rejects.toThrow();
    await db.exec('reset role');
  });
});

describe('moving a mistaken entry back to pending', () => {
  let tok, adm;
  beforeAll(async () => {
    tok = (await call('login', ['staff', '4821'])).token;
    adm = (await call('login', ['admin', '7310'])).token;
  });

  it('removes the entry from the records and balance and holds the same money as a pending job', async () => {
    const e = await call('add_entry', [tok, 'print', 5, null, 0, 'Thesis', 'transfer']);   // 5 pages = 350 at default rates
    const price = Number(e.final_price);
    const b0 = await call('balance_summary', [tok]);
    const held0 = await call('pending_summary', [tok]);
    await expect(call('entry_to_pending', [tok, e.id, '  '])).rejects.toThrow(/BAD_CUSTOMER/);
    const job = await call('entry_to_pending', [tok, e.id, ' Emeka ']);
    expect(job.customer_name).toBe('Emeka');
    expect(job.status).toBe('pending');
    expect(job.print_qty).toBe(5);
    expect(Number(job.print_price)).toBe(price);
    expect(job.payment_mode).toBe('transfer');
    expect(job.note).toBe('Thesis');
    expect(new Date(job.received_at).getTime()).toBe(new Date(e.created_at).getTime());   // keeps the day it was paid
    expect(await one('select id from entries where id = $1', [e.id])).toBeFalsy();
    const b1 = await call('balance_summary', [tok]);
    expect(Number(b0.collected_transfer) - Number(b1.collected_transfer)).toBe(price);    // out of the balance
    const held1 = await call('pending_summary', [tok]);
    expect(Number(held1.held_transfer) - Number(held0.held_transfer)).toBe(price);        // into the held money
    const audit = await q('select * from public.admin_audit($1, 200)', [adm]);
    const a = audit.find((x) => x.action === 'to_pending');
    expect(a.before.id).toBe(e.id);
    expect(a.after.customer_name).toBe('Emeka');
    await expect(call('entry_to_pending', [tok, e.id, 'Emeka'])).rejects.toThrow(/NOT_FOUND/);

    // and it can be marked done again later, giving a normal entry
    const r = await call('complete_pending', [tok, job.id, 0, 0]);
    expect(Number(r.entries[0].final_price)).toBe(price);
    const b2 = await call('balance_summary', [tok]);
    expect(Number(b2.collected_transfer)).toBe(Number(b0.collected_transfer));
  });

  it('a photocopy entry works too, and handed-over entries are locked', async () => {
    const e = await call('add_entry', [tok, 'photocopy', 3, null, 1, null, 'cash']);
    const job = await call('entry_to_pending', [tok, e.id, 'Ngozi']);
    expect(job.copy_qty).toBe(3);
    expect(Number(job.copy_price)).toBe(Number(e.final_price));
    expect(job.print_qty).toBe(0);
    const e2 = await call('add_entry', [tok, 'print', 1, null, 0, null, 'cash']);
    const d = (await one(`select (now() at time zone 'Africa/Lagos')::date::text as d`)).d;
    await call('create_handover', [tok, '2020-01-01', d, null]);
    await expect(call('entry_to_pending', [tok, e2.id, 'Late'])).rejects.toThrow(/HANDED_OVER_LOCKED/);
  });
});
