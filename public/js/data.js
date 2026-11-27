import { dayKey, uid } from './util.js';

export const QUICK = [30, 60, 90, 120, 150];
export const QUICK_MINUTES = [5, 10, 15, 20, 30];

const K = {
  token: 'naiji.token',
  records: 'naiji.records',
  outbox: 'naiji.outbox',
  sync: 'naiji.sync',
  prefs: 'naiji.prefs',
};

export const state = {
  token: '',
  records: new Map(), // id -> record (tombstones included)
  outbox: [], // pending changes, each with a local `rev`
  lastSync: 0,
  syncing: false,
  queued: false,
  syncError: '',
  authError: '',
  tab: 'home',
  draft: null,
  sheet: null,
  prefs: { type: 'formula', method: 'bottle', amount: 90, minutes: 10, side: 'both' },
};

/* ---------------- persistence ---------------- */

const readJSON = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

export function loadLocal() {
  state.token = localStorage.getItem(K.token) || '';
  state.records = new Map((readJSON(K.records, []) || []).map((r) => [r.id, r]));
  // entries written before v1.1 have no `rev`; give them one so an in-flight
  // upload can be matched to the exact queue entry
  state.outbox = (readJSON(K.outbox, []) || []).map((entry) => (entry.rev ? entry : { ...entry, rev: uid() }));
  state.lastSync = Number(localStorage.getItem(K.sync) || 0) || 0;
  state.prefs = readJSON(K.prefs, null) || { type: 'formula', method: 'bottle', amount: 90, minutes: 10, side: 'both' };
  state.draft = draftFor(state.prefs);
}

export const persistRecords = () => localStorage.setItem(K.records, JSON.stringify([...state.records.values()]));
export const persistOutbox = () => localStorage.setItem(K.outbox, JSON.stringify(state.outbox));
export const persistSync = () => localStorage.setItem(K.sync, String(state.lastSync));
export const persistPrefs = () => localStorage.setItem(K.prefs, JSON.stringify(state.prefs));

export function rememberPrefs(record) {
  const previous = state.prefs || {};
  state.prefs = {
    type: record.type,
    method: record.method === 'nurse' ? 'nurse' : 'bottle',
    // keep the last used values so switching mode later still has sensible defaults
    amount: record.amount > 0 ? record.amount : previous.amount || 90,
    minutes: record.minutes > 0 ? record.minutes : previous.minutes || 10,
    side: record.side || previous.side || 'both',
  };
  persistPrefs();
}

/* ---------------- records ---------------- */

export const draftFor = (prefs) => {
  const amount = prefs.amount > 0 ? prefs.amount : 90;
  const minutes = prefs.minutes > 0 ? prefs.minutes : 10;
  return {
    time: Date.now(),
    type: prefs.type === 'breast' ? 'breast' : 'formula',
    method: prefs.method === 'nurse' ? 'nurse' : 'bottle',
    amount,
    amountCustom: !QUICK.includes(amount),
    amountValue: QUICK.includes(amount) ? '' : String(amount),
    minutes,
    minutesCustom: !QUICK_MINUTES.includes(minutes),
    minutesValue: QUICK_MINUTES.includes(minutes) ? '' : String(minutes),
    side: ['left', 'right', 'both'].includes(prefs.side) ? prefs.side : 'both',
  };
};

export const allRecords = () => [...state.records.values()].filter((r) => !r.deleted);

export const sortedRecords = () => allRecords().sort((a, b) => b.time - a.time);

export const todayRecords = () => {
  const today = dayKey(Date.now());
  return sortedRecords().filter((r) => dayKey(r.time) === today);
};

export const lastRecord = () => sortedRecords()[0] || null;

export const totalMl = (list) => list.reduce((sum, r) => sum + r.amount, 0);

/**
 * Store a local change and queue it for upload.
 * The queued entry carries a random `rev` so an in-flight upload can tell
 * whether the record changed again while it was being sent.
 */
export function commit(record) {
  const entry = {
    id: record.id,
    time: record.time,
    amount: record.amount,
    type: record.type,
    method: record.method === 'nurse' ? 'nurse' : 'bottle',
    minutes: record.minutes || 0,
    side: record.side || '',
    note: record.note || '',
    deleted: record.deleted ? 1 : 0,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    rev: uid(),
  };

  state.records.set(record.id, {
    id: entry.id,
    time: entry.time,
    amount: entry.amount,
    type: entry.type,
    method: entry.method,
    minutes: entry.minutes,
    side: entry.side,
    note: entry.note,
    deleted: entry.deleted,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  });
  persistRecords();

  const index = state.outbox.findIndex((o) => o.id === record.id);
  if (index >= 0) state.outbox[index] = entry;
  else state.outbox.push(entry);
  persistOutbox();
  return entry;
}

export function recordFor(id) {
  return state.records.get(id) || null;
}

/** Apply a record from the server. `force` trusts the server's copy (our own push). */
export function applyServerRecord(record, force = false) {
  const local = state.records.get(record.id);
  if (!force && local && local.updatedAt > record.updatedAt) return false;
  state.records.set(record.id, record);
  return true;
}


/* ---------------- session ---------------- */

export function lock(message = '') {
  state.token = '';
  state.authError = message;
  state.sheet = null;
  state.queued = false;
  localStorage.removeItem(K.token);
}

export function unlockWith(token) {
  state.token = token;
  state.authError = '';
  localStorage.setItem(K.token, token);
}
