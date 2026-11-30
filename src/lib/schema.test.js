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

  it('admin can reset the staff PIN; next login forces a change again', async () => {
    const adm = (await call('login', ['admin', '7310'])).token;
    await call('admin_reset_staff_pin', [adm]);
    const r = await call('login', ['staff', '0000']);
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
