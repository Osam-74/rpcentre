import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const configured = Boolean(url && key);
const supabase = configured ? createClient(url, key, { auth: { persistSession: false } }) : null;

// Friendly messages for the errors raised by supabase/schema.sql
const MESSAGES = {
  SESSION_EXPIRED: 'Your session has ended. Please enter the PIN again.',
  ADMIN_ONLY: 'This needs the admin PIN.',
  ADMIN_PIN_WRONG: 'Admin PIN is incorrect.',
  ADMIN_LOCKED: 'Admin PIN is locked for 5 minutes after too many wrong tries.',
  PIN_DEFAULT: 'You cannot use 0000. Choose a different PIN.',
  PIN_FORMAT: 'PIN must be exactly 4 digits.',
  BAD_RATE: 'Rates cannot be negative.',
  BAD_QTY: 'Enter a quantity of 1 or more.',
  BAD_PAYMENT: 'Choose Cash or Transfer.',
  NOT_FOUND: 'That record no longer exists.',
  PIN_TAKEN: 'Another staff member already uses that PIN. Choose a different one.',
  NAME_TAKEN: 'A staff member with that name already exists.',
  BAD_NAME: 'Enter a name (1 to 40 characters).',
  BAD_AMOUNT: 'Enter an amount greater than 0.',
  BAD_CUSTOMER: 'Enter the customer or representative name.',
  BAD_REASON: 'Give a short reason (at least 3 letters).',
  NOT_PENDING: 'This job is not pending any more. Refresh the list.',
  BAD_DESC: 'Say what the money was spent on.',
  BAD_DATE: 'The date cannot be in the future.',
  BAD_RANGE: 'Choose a valid range of days (not in the future).',
  BAD_ITEMS: 'Enter printing, photocopy, or both.',
  NOTHING_TO_HAND_OVER: 'There is nothing left to hand over in those days.',
  HANDED_OVER_LOCKED: 'This was already handed over, so it is locked. Ask the admin to undo the handover first.',
};

export class ApiError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export async function rpc(fn, args = {}) {
  if (!supabase) throw new ApiError('NOT_CONFIGURED', 'The app is not connected to its database yet.');
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    const code = Object.keys(MESSAGES).find((c) => (error.message || '').includes(c));
    throw new ApiError(code || 'ERROR', code ? MESSAGES[code] : error.message || 'Something went wrong.');
  }
  return data;
}

export const api = {
  login: (role, pin) => rpc('login', { p_role: role, p_pin: pin }),
  logout: (token) => rpc('logout', { p_token: token }),
  changeOwnPin: (token, pin) => rpc('change_own_pin', { p_token: token, p_new_pin: pin }),
  getRates: () => rpc('get_rates'),
  setRates: (token, adminPin, r) =>
    rpc('set_rates', {
      p_token: token, p_admin_pin: adminPin,
      p_print_bundle: r.print_bundle_price, p_print_single: r.print_single_price,
      p_copy_bundle: r.copy_bundle_price, p_copy_single: r.copy_single_price,
    }),
  addEntry: (token, e) =>
    rpc('add_entry', {
      p_token: token, p_type: e.type, p_quantity: e.quantity,
      p_final_price: e.final_price ?? null, p_waste: e.waste ?? 0, p_note: e.note ?? '',
      p_payment_mode: e.payment_mode,
    }),
  updateEntry: (token, id, e) =>
    rpc('update_entry', {
      p_token: token, p_id: id, p_quantity: e.quantity, p_final_price: e.final_price ?? null,
      p_waste: e.waste ?? 0, p_note: e.note ?? '', p_recalculate: !!e.recalculate,
      p_payment_mode: e.payment_mode ?? null,
    }),
  deleteEntry: (token, id) => rpc('delete_entry', { p_token: token, p_id: id }),
  listEntries: (token, from, to, type = null) =>
    rpc('list_entries', { p_token: token, p_from: from, p_to: to, p_type: type }),
  addEntries: (token, items, paymentMode, note) =>
    rpc('add_entries', { p_token: token, p_items: items, p_payment_mode: paymentMode, p_note: note ?? '' }),
  addPending: (token, j) =>
    rpc('add_pending', { p_token: token, p_name: j.name, p_print_qty: j.print_qty, p_print_price: j.print_price, p_copy_qty: j.copy_qty, p_copy_price: j.copy_price, p_payment_mode: j.payment_mode, p_note: j.note ?? '' }),
  listPending: (token, status = 'pending') => rpc('list_pending', { p_token: token, p_status: status }),
  cancelPending: (token, id, reason) => rpc('cancel_pending', { p_token: token, p_id: id, p_reason: reason }),
  entryToPending: (token, id, name) => rpc('entry_to_pending', { p_token: token, p_id: id, p_name: name }),
  pendingSummary: (token) => rpc('pending_summary', { p_token: token }),
  completePending: (token, id, printWaste = 0, copyWaste = 0) => rpc('complete_pending', { p_token: token, p_id: id, p_print_waste: printWaste, p_copy_waste: copyWaste }),
  addExpense: (token, x) =>
    rpc('add_expense', { p_token: token, p_amount: x.amount, p_description: x.description, p_paid_from: x.paid_from, p_date: x.date || null }),
  deleteExpense: (token, id) => rpc('delete_expense', { p_token: token, p_id: id }),
  listExpenses: (token, from, to) => rpc('list_expenses', { p_token: token, p_from: from, p_to: to }),
  balance: (token) => rpc('balance_summary', { p_token: token }),
  handoverPreview: (token, from, to) => rpc('handover_preview', { p_token: token, p_from: from, p_to: to }),
  createHandover: (token, from, to, note) => rpc('create_handover', { p_token: token, p_from: from, p_to: to, p_note: note ?? '' }),
  listHandovers: (token, limit = 20) => rpc('list_handovers', { p_token: token, p_limit: limit }),
  dailyBackup: (token) => rpc('ensure_daily_backup', { p_token: token }),
  admin: {
    listStaff: (token) => rpc('admin_list_staff', { p_token: token }),
    addStaff: (token, name, tempPin) => rpc('admin_add_staff', { p_token: token, p_name: name, p_temp_pin: tempPin }),
    renameStaff: (token, id, name) => rpc('admin_rename_staff', { p_token: token, p_id: id, p_name: name }),
    resetStaffPin: (token, id, tempPin) => rpc('admin_reset_staff_pin', { p_token: token, p_id: id, p_temp_pin: tempPin }),
    setStaffActive: (token, id, active) => rpc('admin_set_staff_active', { p_token: token, p_id: id, p_active: active }),
    audit: (token, limit = 300) => rpc('admin_audit', { p_token: token, p_limit: limit }),
    exportAll: (token) => rpc('admin_export_all', { p_token: token }),
    restore: (token, data) => rpc('admin_restore', { p_token: token, p_data: data }),
    undoHandover: (token, id) => rpc('admin_undo_handover', { p_token: token, p_id: id }),
    listBackups: (token) => rpc('admin_list_backups', { p_token: token }),
    getBackup: (token, id) => rpc('admin_get_backup', { p_token: token, p_id: id }),
  },
};
