import { applyServerRecord, persistOutbox, persistRecords, persistSync, state } from './data.js';

const TIMEOUT_MS = 15000;

let notify = () => {};
let authFailed = () => {};

export const onSyncUpdate = (fn) => {
  notify = fn;
};
export const onAuthFailed = (fn) => {
  authFailed = fn;
};

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const request = (path, options = {}) => send(path, options, AbortSignal.timeout(TIMEOUT_MS));

async function send(path, options, signal) {
  let response;
  try {
    response = await fetch(path, {
      ...options,
      signal,
      headers: {
        'content-type': 'application/json',
        'x-app-token': state.token,
        ...(options.headers || {}),
      },
    });
  } catch (err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) throw new ApiError('连接超时', 0);
    throw new ApiError('网络不可用', 0);
  }

  let data = {};
  try {
    data = await response.json();
  } catch {
    /* empty body */
  }
  if (!response.ok) throw new ApiError(data.error || `HTTP ${response.status}`, response.status);
  return data;
}

/** Check a passphrase against the server without keeping it. */
export async function verifyToken(token) {
  const previous = state.token;
  state.token = token;
  try {
    await request(`/api/records?since=${Date.now()}`);
    return true;
  } finally {
    state.token = previous;
  }
}

export async function sync() {
  if (!state.token) return;
  if (state.syncing) {
    state.queued = true;
    return;
  }

  state.syncing = true;
  notify({ started: true });

  let changed = false;
  const pendingBefore = state.outbox.length;
  const hadError = Boolean(state.syncError);

  try {
    // 1. upload queued changes, newest state wins on the server
    for (const entry of [...state.outbox]) {
      const { rev, ...payload } = entry;
      const result = await request('/api/records', { method: 'POST', body: JSON.stringify(payload) });

      const index = state.outbox.findIndex((o) => o.rev === rev);
      const stillLatest = index >= 0;
      if (!stillLatest) continue; // edited again while in flight; a follow-up sync will send it

      state.outbox.splice(index, 1);
      persistOutbox();
      if (result.record) changed = applyServerRecord(result.record, true) || changed;
    }

    // 2. pull everything that changed on other devices
    const data = await request(`/api/records?since=${state.lastSync}`);
    for (const record of data.records || []) {
      if (state.outbox.some((o) => o.id === record.id)) continue;
      changed = applyServerRecord(record) || changed;
    }

    state.lastSync = data.serverTime || Date.now();
    persistRecords();
    persistSync();
    state.syncError = '';
  } catch (err) {
    if (err.status === 401) {
      authFailed('口令已失效，请重新输入');
      return;
    }
    state.syncError = err.message || '网络不可用';
  } finally {
    state.syncing = false;
    const pendingChanged = state.outbox.length !== pendingBefore;
    notify({ changed: changed || pendingChanged || hadError !== Boolean(state.syncError) });
    if (state.queued) {
      state.queued = false;
      setTimeout(sync, 60);
    }
  }
}
