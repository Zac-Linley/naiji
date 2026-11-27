const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });

function secureEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const encoder = new TextEncoder();
const PBKDF2_ITERATIONS = 10000;

const toBase64 = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
};

const fromBase64 = (value) => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

async function derive(passcode, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(passcode), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256);
}

/** Stored as `pbkdf2$iterations$salt$hash` (base64). */
async function hashPasscode(passcode) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(passcode, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

async function verifyPasscode(passcode, stored) {
  const [scheme, iterations, salt, hash] = String(stored).split('$');
  if (scheme !== 'pbkdf2' || !salt || !hash) return false;

  const expected = fromBase64(hash);
  const actual = new Uint8Array(await derive(passcode, fromBase64(salt), Number(iterations) || PBKDF2_ITERATIONS));
  if (actual.length !== expected.length) return false;

  let diff = 0;
  for (let i = 0; i < actual.length; i += 1) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

async function readPasscodeHash(env) {
  try {
    const row = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'passcode_hash'`).first();
    return row ? row.value : '';
  } catch {
    return ''; // table not migrated yet: fall back to the deploy-time token
  }
}

async function isAuthorized(request, env) {
  const token = request.headers.get('x-app-token') || '';
  if (!token) return false;

  const stored = await readPasscodeHash(env);
  if (stored) return verifyPasscode(token, stored);

  return Boolean(env.APP_TOKEN) && secureEqual(token, env.APP_TOKEN);
}

async function changePasscode(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: '请求格式错误' }, 400);
  }

  const next = String(body && body.next ? body.next : '').trim();
  if (next.length < 4) return json({ error: '新口令至少 4 个字符' }, 400);
  if (next.length > 64) return json({ error: '新口令最多 64 个字符' }, 400);

  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('passcode_hash', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  )
    .bind(await hashPasscode(next), Date.now())
    .run();

  return json({ ok: true, serverTime: Date.now() });
}

async function passcodeInfo(env) {
  return json({ custom: Boolean(await readPasscodeHash(env)) });
}

const toClient = (row) => ({
  id: row.id,
  time: row.time,
  amount: row.amount,
  type: row.type,
  method: row.method || 'bottle',
  minutes: row.minutes || 0,
  side: row.side || '',
  note: row.note,
  deleted: row.deleted,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** Validate a record from the client. Timestamps are assigned by the server. */
function normalize(body) {
  if (!body || typeof body !== 'object') throw new Error('无效数据');

  const id = String(body.id || '');
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(id)) throw new Error('无效的记录编号');

  const time = Math.floor(Number(body.time));
  if (!Number.isFinite(time) || time < 946684800000 || time > 4102444800000) throw new Error('时间不合法');

  const type = body.type === 'breast' ? 'breast' : 'formula';
  const method = type === 'breast' && body.method === 'nurse' ? 'nurse' : 'bottle';

  let amount = Math.floor(Number(body.amount)) || 0;
  let minutes = Math.floor(Number(body.minutes)) || 0;
  const requestedSide = String(body.side || '');
  const side = ['left', 'right', 'both'].includes(requestedSide) ? requestedSide : 'both';

  if (method === 'nurse') {
    if (minutes < 1 || minutes > 240) throw new Error('亲喂时长不合法');
    amount = 0;
  } else {
    if (amount < 1 || amount > 2000) throw new Error('奶量不合法');
    minutes = 0;
  }

  return {
    id,
    time,
    amount,
    type,
    method,
    minutes,
    side: method === 'nurse' ? side : '',
    note: String(body.note || '').slice(0, 200),
    deleted: body.deleted ? 1 : 0,
  };
}

async function listRecords(url, env) {
  const parsed = Math.floor(Number(url.searchParams.get('since') || 0));
  const since = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;

  // Captured before the read: anything written after this instant is picked up
  // by the next request, and anything written before is in the result.
  const serverTime = Date.now();

  const { results } = await env.DB.prepare(
    `SELECT id, time, amount, type, method, minutes, side, note, deleted, created_at, updated_at
       FROM records
      WHERE updated_at >= ?
      ORDER BY updated_at ASC`
  )
    .bind(since)
    .all();

  return json({ records: (results || []).map(toClient), serverTime });
}

async function saveRecord(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: '请求格式错误' }, 400);
  }

  let record;
  try {
    record = normalize(body);
  } catch (err) {
    return json({ error: err.message }, 400);
  }

  const now = Date.now();

  // Server-side, monotonic timestamps keep every device's cursor consistent:
  // a slow client clock can no longer hide a row from another device's pull.
  await env.DB.prepare(
    `INSERT INTO records (id, time, amount, type, method, minutes, side, note, deleted, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       time = excluded.time,
       amount = excluded.amount,
       type = excluded.type,
       method = excluded.method,
       minutes = excluded.minutes,
       side = excluded.side,
       note = excluded.note,
       deleted = excluded.deleted,
       updated_at = max(excluded.updated_at, records.updated_at + 1)`
  )
    .bind(
      record.id,
      record.time,
      record.amount,
      record.type,
      record.method,
      record.minutes,
      record.side,
      record.note,
      record.deleted,
      now,
      now
    )
    .run();

  const row = await env.DB.prepare(
    `SELECT id, time, amount, type, method, minutes, side, note, deleted, created_at, updated_at FROM records WHERE id = ?`
  )
    .bind(record.id)
    .first();

  return json({ record: row ? toClient(row) : null, serverTime: Date.now() });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    if (url.pathname === '/api/health') return json({ ok: true, serverTime: Date.now() });

    if (!(await isAuthorized(request, env))) {
      // slow down passcode guessing a little
      if (url.pathname === '/api/passcode') await new Promise((resolve) => setTimeout(resolve, 300));
      return json({ error: 'unauthorized' }, 401);
    }

    try {
      if (url.pathname === '/api/records' && request.method === 'GET') return await listRecords(url, env);
      if (url.pathname === '/api/records' && request.method === 'POST') return await saveRecord(request, env);
      if (url.pathname === '/api/passcode' && request.method === 'POST') return await changePasscode(request, env);
      if (url.pathname === '/api/passcode' && request.method === 'GET') return await passcodeInfo(env);
      return json({ error: 'not_found' }, 404);
    } catch (err) {
      return json({ error: String(err && err.message ? err.message : err) }, 500);
    }
  },
};
