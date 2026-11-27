import {
  QUICK,
  QUICK_MINUTES,
  allRecords,
  commit,
  draftFor,
  loadLocal,
  lock,
  recordFor,
  rememberPrefs,
  sortedRecords,
  state,
  unlockWith,
} from './data.js';
import { onAuthFailed, onSyncUpdate, sync, verifyToken } from './sync.js';
import { dateLabel, dayKey, hhmm, pad, toast, typeLabel, uid } from './util.js';
import * as view from './view.js';

const app = document.getElementById('app');
const editDialog = document.getElementById('edit-dialog');
const pickerDialog = document.getElementById('picker-dialog');
const passcodeDialog = document.getElementById('passcode-dialog');

const WHEEL_ITEM = 40;
let picker = null;
let preserveSheet = false;
const wheelTimers = {};

let shellMounted = false;
let mountedTab = '';
let sheetCache = '';
let hiddenAt = Date.now();

/* ---------------- rendering ---------------- */

function setHTML(el, html) {
  if (!el || el.__html === html) return;
  el.innerHTML = html;
  el.__html = html;
}

const $ = (selector, root = document) => root.querySelector(selector);

function render() {
  if (!state.token) {
    renderLock();
    return;
  }

  if (!shellMounted) {
    app.innerHTML = view.shellHTML();
    shellMounted = true;
    mountedTab = '';
  }

  setHTML($('#r-topbar'), view.topbarHTML());
  setHTML($('#r-tabbar'), view.tabbarHTML());

  if (mountedTab !== state.tab) {
    $('#r-main').innerHTML = view.skeletonHTML(state.tab);
    mountedTab = state.tab;
  }

  if (state.tab === 'home') {
    setHTML($('#r-summary'), view.summaryHTML());
    setHTML($('#r-composer'), view.composerHTML());
    setHTML($('#r-list'), view.listHTML());
    const list = $('#r-list');
    if (list) list.hidden = allRecords().length === 0;
  } else if (state.tab === 'history') {
    setHTML($('#r-body'), view.historyHTML());
  } else {
    setHTML($('#r-body'), view.settingsHTML());
  }

  renderSheet();
}

function renderLock(force = false) {
  if (!force && mountedTab === 'lock') return;
  shellMounted = false;
  mountedTab = 'lock';
  app.innerHTML = view.lockHTML();
  const input = $('.lock input');
  if (input) input.focus({ preventScroll: true });
}

function showLockError() {
  const error = $('.lock .err');
  if (error) error.textContent = state.authError || '';
  const input = $('.lock input');
  if (input) {
    input.focus({ preventScroll: true });
    input.select();
  }
}

function renderSheet() {
  if (picker) return; // the picker temporarily replaces the sheet
  if (!state.sheet) {
    if (editDialog.open) editDialog.close();
    return;
  }
  const html = view.sheetHTML();
  if (html !== sheetCache) {
    sheetCache = html;
    editDialog.innerHTML = html;
  }
  if (!editDialog.open) {
    editDialog.showModal();
    editDialog.focus({ preventScroll: true });
  }
}

/* ---------------- time picker ---------------- */

function isCurrentMonth(view) {
  const now = new Date();
  return view.y > now.getFullYear() || (view.y === now.getFullYear() && view.m >= now.getMonth());
}

function openPicker(target, ts) {
  const date = new Date(ts);
  if (target === 'sheet' && editDialog.open) {
    preserveSheet = true;
    editDialog.close();
  }

  picker = {
    target,
    day: new Date(date.getFullYear(), date.getMonth(), date.getDate()),
    hour: date.getHours(),
    minute: date.getMinutes(),
    view: { y: date.getFullYear(), m: date.getMonth() },
    days: new Set(allRecords().map((r) => dayKey(r.time))),
  };
  renderPicker();
}

function closePicker() {
  picker = null;
  renderPicker();
}

/** Build the dialog once; later changes update it in place so nothing closes. */
function renderPicker() {
  if (!picker) {
    if (pickerDialog.open) pickerDialog.close();
    return;
  }
  pickerDialog.innerHTML = view.pickerHTML(picker);

  // show first: a closed <dialog> has no layout, so scrollTop would be ignored
  if (!pickerDialog.open) {
    pickerDialog.showModal();
    pickerDialog.focus({ preventScroll: true });
  }
  wireWheels();
  scrollWheels();
}

function renderMonth() {
  if (!picker) return;
  const title = pickerDialog.querySelector('.cal-title');
  if (title) title.textContent = `${picker.view.y}年${picker.view.m + 1}月`;

  const grid = pickerDialog.querySelector('.cal-grid');
  if (grid) grid.innerHTML = view.calendarGridHTML(picker);

  const next = pickerDialog.querySelector('[data-action="cal-next"]');
  if (next) next.disabled = isCurrentMonth(picker.view);
}

function updatePickerValue() {
  const label = pickerDialog.querySelector('#picker-value');
  if (!label || !picker) return;
  label.textContent = `${dateLabel(picker.day.getTime())} · ${pad(picker.hour)}:${pad(picker.minute)}`;
}

function markWheel(wheel, index) {
  wheel.querySelectorAll('.wheel-item').forEach((item, i) => item.classList.toggle('on', i === index));
}

function scrollWheels() {
  if (!picker) return;
  const hour = pickerDialog.querySelector('.wheel[data-wheel="hour"]');
  const minute = pickerDialog.querySelector('.wheel[data-wheel="minute"]');
  // jump straight to the value: a half-finished smooth scroll would make a
  // later "完成" read a stale position
  if (hour) {
    hour.scrollTop = picker.hour * WHEEL_ITEM;
    markWheel(hour, picker.hour);
  }
  if (minute) {
    minute.scrollTop = picker.minute * WHEEL_ITEM;
    markWheel(minute, picker.minute);
  }
}

function wireWheels() {
  pickerDialog.querySelectorAll('.wheel').forEach((wheel) => {
    const kind = wheel.dataset.wheel;
    wheel.addEventListener(
      'scroll',
      () => {
        clearTimeout(wheelTimers[kind]);
        wheelTimers[kind] = setTimeout(() => settleWheel(wheel, kind), 100);
      },
      { passive: true }
    );
    wheel.addEventListener('click', (event) => {
      const item = event.target.closest('.wheel-item');
      if (!item) return;
      const index = Number(item.dataset.index);
      setWheelValue(kind, index, wheel);
      wheel.scrollTop = index * WHEEL_ITEM;
    });
  });
}

function settleWheel(wheel, kind) {
  if (!picker) return;
  const count = wheel.querySelectorAll('.wheel-item').length;
  const index = Math.max(0, Math.min(count - 1, Math.round(wheel.scrollTop / WHEEL_ITEM)));
  setWheelValue(kind, index, wheel);
}

function setWheelValue(kind, index, wheel) {
  if (!picker) return;
  picker[kind] = index;
  markWheel(wheel, index);
  updatePickerValue();
}

function readWheels() {
  if (!picker) return;
  const hour = pickerDialog.querySelector('.wheel[data-wheel="hour"]');
  const minute = pickerDialog.querySelector('.wheel[data-wheel="minute"]');
  if (hour) picker.hour = Math.max(0, Math.min(23, Math.round(hour.scrollTop / WHEEL_ITEM)));
  if (minute) picker.minute = Math.max(0, Math.min(59, Math.round(minute.scrollTop / WHEEL_ITEM)));
}

function selectDay(ts) {
  if (!picker) return;
  picker.day = new Date(ts);
  const key = dayKey(ts);
  pickerDialog.querySelectorAll('.cal-day').forEach((day) => {
    day.classList.toggle('on', dayKey(Number(day.dataset.ts)) === key);
  });
  updatePickerValue();
}

/** Apply a preset (现在 / N 分钟前) to the current selection without closing. */
function applyPreset(ts) {
  if (!picker) return;
  const date = new Date(ts);
  picker.day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  picker.hour = date.getHours();
  picker.minute = date.getMinutes();

  if (picker.view.y !== date.getFullYear() || picker.view.m !== date.getMonth()) {
    picker.view = { y: date.getFullYear(), m: date.getMonth() };
    renderMonth();
  } else {
    selectDay(picker.day.getTime());
  }
  scrollWheels();
  updatePickerValue();
}

function pickerTime() {
  return new Date(picker.day.getFullYear(), picker.day.getMonth(), picker.day.getDate(), picker.hour, picker.minute).getTime();
}

function applyPicker(ts) {
  if (!picker) return;
  if (picker.target === 'draft') {
    state.draft.time = ts;
    closePicker();
    render();
  } else if (state.sheet) {
    state.sheet.time = ts;
    closePicker();
    renderSheet();
  }
}

/* ---------------- actions ---------------- */

function setTab(tab) {
  if (state.tab === tab) return;
  state.tab = tab;
  render();
  window.scrollTo(0, 0);
}

let lastSaveAt = 0;

function saveComposer() {
  const draft = state.draft;
  const nurse = draft.type === 'breast' && draft.method === 'nurse';

  if (nurse ? !(draft.minutes > 0) : !(draft.amount > 0)) {
    toast(nurse ? '先选一个时长' : '先选一个奶量');
    return;
  }

  const now = Date.now();
  if (now - lastSaveAt < 700) return; // 手滑连点
  lastSaveAt = now;

  const record = {
    id: uid(),
    time: draft.time,
    type: draft.type,
    method: nurse ? 'nurse' : 'bottle',
    amount: nurse ? 0 : Math.round(draft.amount),
    minutes: nurse ? Math.round(draft.minutes) : 0,
    side: nurse ? draft.side : '',
    note: '',
    deleted: 0,
    createdAt: now,
    updatedAt: now,
  };

  commit(record);
  rememberPrefs(record);

  state.draft = draftFor(state.prefs);
  render();
  toast(nurse ? `已记下 亲喂 ${record.minutes} 分钟` : `已记下 ${record.amount} ml ${typeLabel(record.type)}`);
  sync();
}

function openSheet(id) {
  const record = recordFor(id);
  if (!record) return;
  if (picker) closePicker();

  const amount = record.amount > 0 ? record.amount : state.prefs.amount || 90;
  const minutes = record.minutes > 0 ? record.minutes : state.prefs.minutes || 10;

  state.sheet = {
    id,
    time: record.time,
    type: record.type,
    method: record.method === 'nurse' ? 'nurse' : 'bottle',
    amount,
    amountCustom: !QUICK.includes(amount),
    amountValue: QUICK.includes(amount) ? '' : String(amount),
    minutes,
    minutesCustom: !QUICK_MINUTES.includes(minutes),
    minutesValue: QUICK_MINUTES.includes(minutes) ? '' : String(minutes),
    side: record.side || state.prefs.side || 'both',
    createdAt: record.createdAt,
  };

  renderSheet();
}

function closeSheet() {
  state.sheet = null;
  renderSheet();
}

function saveSheet() {
  const sheet = state.sheet;
  if (!sheet) return;

  const nurse = sheet.type === 'breast' && sheet.method === 'nurse';
  if (nurse ? !(sheet.minutes > 0) : !(sheet.amount > 0)) {
    toast(nurse ? '先选一个时长' : '先选一个奶量');
    return;
  }

  const now = Date.now();
  commit({
    id: sheet.id,
    time: sheet.time,
    type: sheet.type,
    method: nurse ? 'nurse' : 'bottle',
    amount: nurse ? 0 : Math.round(sheet.amount),
    minutes: nurse ? Math.round(sheet.minutes) : 0,
    side: nurse ? sheet.side : '',
    note: '',
    deleted: 0,
    createdAt: sheet.createdAt || now,
    updatedAt: now,
  });
  closeSheet();
  render();
  toast('已保存');
  sync();
}

function deleteSheetRecord() {
  const sheet = state.sheet;
  if (!sheet) return;
  const existing = recordFor(sheet.id);
  if (!existing) {
    closeSheet();
    return;
  }
  commit({ ...existing, deleted: 1, updatedAt: Date.now() });
  closeSheet();
  render();
  sync();
  toast('已删除', { action: '撤销', duration: 6000, onAction: () => restoreRecord(existing) });
}

function restoreRecord(record) {
  if (!state.records.get(record.id)?.deleted) return;
  commit({ ...record, deleted: 0, updatedAt: Date.now() });
  render();
  sync();
  toast('已恢复');
}

const sideLabel = (side) => (side === 'right' ? '右侧' : side === 'both' ? '双侧' : '左侧');

function exportCsv() {
  const rows = sortedRecords().sort((a, b) => a.time - b.time);
  const lines = ['日期,时间,类型,方式,奶量(ml),时长(分钟),侧'];
  for (const row of rows) {
    const nurse = row.type === 'breast' && row.method === 'nurse';
    lines.push(
      [
        dayKey(row.time),
        hhmm(row.time),
        typeLabel(row.type),
        nurse ? '亲喂' : '瓶喂',
        nurse ? '' : row.amount,
        nurse ? row.minutes : '',
        nurse ? sideLabel(row.side) : '',
      ].join(',')
    );
  }
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `奶记-${dayKey(Date.now())}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('已导出 CSV');
}

async function unlock(rawToken) {
  const token = String(rawToken || '').trim();
  if (!token) return;

  try {
    await verifyToken(token);
    unlockWith(token);
    state.lastSync = 0;
    shellMounted = false;
    mountedTab = '';
    render();
    sync();
    toast('已连接');
  } catch (err) {
    state.authError = err.status === 401 ? '口令不对，再试一次' : '连不上服务器，稍后再试';
    showLockError();
  }
}

/* ---------------- events ---------------- */

document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  if (!el) return;

  switch (el.dataset.action) {
    case 'tab':
      setTab(el.dataset.tab);
      break;

    case 'type':
      state.draft.type = el.dataset.type;
      render();
      break;

    case 'method':
      state.draft.method = el.dataset.method;
      render();
      break;

    case 'amount':
      state.draft.amount = Number(el.dataset.value);
      state.draft.amountCustom = false;
      render();
      break;

    case 'amount-custom':
      state.draft.amountCustom = true;
      state.draft.amountValue = '';
      state.draft.amount = 0;
      render();
      $('[data-input="custom"]')?.focus();
      break;

    case 'minutes':
      state.draft.minutes = Number(el.dataset.value);
      state.draft.minutesCustom = false;
      render();
      break;

    case 'minutes-custom':
      state.draft.minutesCustom = true;
      state.draft.minutesValue = '';
      state.draft.minutes = 0;
      render();
      $('[data-input="minutes-input"]')?.focus();
      break;

    case 'side':
      state.draft.side = el.dataset.side;
      render();
      break;

    case 'save':
      saveComposer();
      break;

    case 'now':
      state.draft.time = Date.now();
      render();
      break;

    case 'pick-time':
      openPicker('draft', state.draft.time);
      break;

    case 'pick-sheet-time':
      if (state.sheet) openPicker('sheet', state.sheet.time);
      break;

    case 'close-picker':
      closePicker();
      break;

    case 'cal-prev':
    case 'cal-next': {
      if (!picker) break;
      const delta = el.dataset.action === 'cal-prev' ? -1 : 1;
      const next = new Date(picker.view.y, picker.view.m + delta, 1);
      picker.view = { y: next.getFullYear(), m: next.getMonth() };
      renderMonth();
      break;
    }

    case 'cal-day':
      selectDay(Number(el.dataset.ts));
      break;

    case 'quick':
      applyPreset(Date.now() - Number(el.dataset.offset || 0));
      break;

    case 'picker-done':
      readWheels();
      applyPicker(pickerTime());
      break;

    case 'edit':
      openSheet(el.dataset.id);
      break;

    case 'close-sheet':
      closeSheet();
      break;

    case 'open-passcode':
      openPasscode();
      break;

    case 'close-passcode':
      passcodeDialog.close();
      break;

    case 's-type':
      state.sheet.type = el.dataset.type;
      renderSheet();
      break;

    case 's-method':
      state.sheet.method = el.dataset.method;
      renderSheet();
      break;

    case 's-amount':
      state.sheet.amount = Number(el.dataset.value);
      state.sheet.amountCustom = false;
      renderSheet();
      break;

    case 's-amount-custom':
      state.sheet.amountCustom = true;
      state.sheet.amountValue = '';
      state.sheet.amount = 0;
      renderSheet();
      $('[data-input="s-custom"]')?.focus();
      break;

    case 's-minutes':
      state.sheet.minutes = Number(el.dataset.value);
      state.sheet.minutesCustom = false;
      renderSheet();
      break;

    case 's-minutes-custom':
      state.sheet.minutesCustom = true;
      state.sheet.minutesValue = '';
      state.sheet.minutes = 0;
      renderSheet();
      $('[data-input="s-minutes-input"]')?.focus();
      break;

    case 's-side':
      state.sheet.side = el.dataset.side;
      renderSheet();
      break;

    case 'save-sheet':
      saveSheet();
      break;

    case 'delete-record':
      deleteSheetRecord();
      break;

    case 'sync':
      toast('正在同步…');
      sync();
      break;

    case 'export':
      exportCsv();
      break;

    case 'lock':
      closeAllDialogs();
      lock('');
      render();
      break;

    default:
      break;
  }
});

document.addEventListener('input', (event) => {
  const el = event.target;
  const kind = el.dataset && el.dataset.input;
  if (!kind) return;

  const value = Number(el.value.replace(/[^\d]/g, '')) || 0;
  if (kind === 'custom') {
    state.draft.amountValue = el.value;
    state.draft.amount = value;
  } else if (kind === 'minutes-input') {
    state.draft.minutesValue = el.value;
    state.draft.minutes = value;
  } else if (kind === 's-custom' && state.sheet) {
    state.sheet.amountValue = el.value;
    state.sheet.amount = value;
  } else if (kind === 's-minutes-input' && state.sheet) {
    state.sheet.minutesValue = el.value;
    state.sheet.minutes = value;
  }
});

document.addEventListener('submit', (event) => {
  const passcodeForm = event.target.closest('form[data-form="passcode"]');
  if (passcodeForm) {
    event.preventDefault();
    submitPasscode(passcodeForm);
    return;
  }

  const unlockForm = event.target.closest('form[data-action="unlock"]');
  if (!unlockForm) return;
  event.preventDefault();
  unlock(new FormData(unlockForm).get('token'));
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (!state.token) return;
    if (Date.now() - hiddenAt > 30 * 60 * 1000 && !state.sheet) {
      state.draft.time = Date.now();
      if (state.tab === 'home') render();
    }
    sync();
  } else {
    hiddenAt = Date.now();
  }
});

window.addEventListener('online', () => {
  if (state.token) sync();
});

/* ---------------- dialogs ---------------- */

function closeAllDialogs() {
  picker = null;
  state.sheet = null;
  if (pickerDialog.open) pickerDialog.close();
  if (passcodeDialog.open) passcodeDialog.close();
  if (editDialog.open) editDialog.close();
}

/** Safari has no `closedby` yet: close when a press starts and ends outside the dialog. */
function enableLightDismiss(dialog) {
  if ('closedBy' in HTMLDialogElement.prototype) return;

  let pressedOutside = false;
  const outside = (event) => {
    const rect = dialog.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  };

  dialog.addEventListener('pointerdown', (event) => {
    pressedOutside = outside(event);
  });
  dialog.addEventListener('pointerup', (event) => {
    if (pressedOutside && outside(event)) dialog.close();
    pressedOutside = false;
  });
}

function wireDialogs() {
  editDialog.addEventListener('close', () => {
    if (editDialog.open) return; // reopened before the event fired
    if (preserveSheet) {
      preserveSheet = false; // closed only so the picker can take its place
      return;
    }
    state.sheet = null;
    sheetCache = '';
    editDialog.replaceChildren();
  });

  pickerDialog.addEventListener('close', () => {
    if (pickerDialog.open) return;
    picker = null;
    pickerDialog.replaceChildren();
    if (state.sheet && !editDialog.open) {
      sheetCache = '';
      // defer: reopening inside the close event would be closed again by the
      // same Escape that closed the picker
      setTimeout(() => {
        if (state.sheet && !picker && !editDialog.open) renderSheet();
      }, 0);
    }
  });


  passcodeDialog.addEventListener('close', () => {
    if (passcodeDialog.open) return;
    passcodeDialog.replaceChildren();
  });

  enableLightDismiss(editDialog);
  enableLightDismiss(pickerDialog);
  enableLightDismiss(passcodeDialog);
}

/* ---------------- sync wiring ---------------- */

onSyncUpdate((event) => {
  if (event.started) {
    if (state.tab === 'settings') render();
    return;
  }
  if (event.changed || state.tab === 'settings') render();
});

onAuthFailed((message) => {
  closeAllDialogs();
  lock(message);
  renderLock(true);
  showLockError();
});

/* ---------------- boot ---------------- */

function registerServiceWorker() {
  const allowed = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if ('serviceWorker' in navigator && allowed) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

function boot() {
  loadLocal();
  wireDialogs();

  if (state.token) {
    render();
    sync();
  } else {
    renderLock(true);
  }

  registerServiceWorker();
  setInterval(() => {
    if (state.token && !document.hidden) sync();
  }, 120000);

  if (['localhost', '127.0.0.1'].includes(location.hostname)) window.__naiji = state;
}

boot();
