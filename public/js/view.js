import { QUICK, QUICK_MINUTES, allRecords, lastRecord, state, todayRecords } from './data.js';
import { dateLabel, dayFullLabel, dayKey, dayLabel, esc, gapParts, hhmm, pad } from './util.js';

/* ---------------- shell ---------------- */

export const shellHTML = () => `
  <div class="wrap">
    <header class="topbar" id="r-topbar"></header>
    <main id="r-main"></main>
  </div>
  <nav class="tabbar" id="r-tabbar"></nav>`;

export function skeletonHTML(tab) {
  if (tab === 'home') {
    return `
      <section class="card summary" id="r-summary"></section>
      <div class="home-grid">
        <section class="card composer" id="r-composer"></section>
        <section class="list" id="r-list"></section>
      </div>`;
  }
  return `<div id="r-body"></div>`;
}

/* ---------------- top / bottom bars ---------------- */

export function topbarHTML() {
  const pending = state.outbox.length;
  return `
    <div class="brand"><img src="/icons/icon-192.png" alt="" />奶记</div>
    <div class="top-side">
      ${pending ? `<span class="sync-pill">待同步 ${pending}</span>` : ''}
      <span class="top-date">${dateLabel(Date.now())}</span>
    </div>`;
}

export function tabbarHTML() {
  const tabs = [
    { id: 'home', label: '记录', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 8.5v7M8.5 12h7"/>' },
    {
      id: 'history',
      label: '历史',
      icon: '<path d="M9 6.5h11M9 12h11M9 17.5h7"/><circle cx="4.6" cy="6.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="4.6" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="4.6" cy="17.5" r="1.2" fill="currentColor" stroke="none"/>',
    },
    {
      id: 'settings',
      label: '设置',
      icon: '<path d="M4 7h8M16 7h4M4 17h4M12 17h8"/><circle cx="14" cy="7" r="2.2"/><circle cx="10" cy="17" r="2.2"/>',
    },
  ];

  return tabs
    .map(
      (tab) => `<button class="${state.tab === tab.id ? 'on' : ''}" data-action="tab" data-tab="${tab.id}" aria-label="${tab.label}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${tab.icon}</svg>
        <span>${tab.label}</span>
      </button>`
    )
    .join('');
}

/* ---------------- controls ---------------- */

const SIDES = [
  ['left', '左侧'],
  ['right', '右侧'],
  ['both', '双侧'],
];

const kindOf = (record) => (record.type === 'formula' ? 'formula' : record.method === 'nurse' ? 'nurse' : 'bottle');

const KIND_LABEL = { formula: '奶粉', bottle: '母乳瓶喂', nurse: '亲喂' };

const sideName = (side) => (side === 'right' ? '右侧' : side === 'both' ? '双侧' : '左侧');

const chipsHTML = (values, value, custom, action) => `
  <div class="chips">${values
    .map(
      (v) =>
        `<button class="chip ${!custom && value === v ? 'on' : ''}" data-action="${action}" data-value="${v}" aria-pressed="${!custom && value === v}">${v}</button>`
    )
    .join('')}<button class="chip wide ${custom ? 'on' : ''}" data-action="${action}-custom" aria-pressed="${custom}">其他</button></div>`;

const customInputHTML = (value, inputName, unit) => {
  const isMl = unit === 'ml';
  return `
  <div class="custom-wrap">
    <input type="number" inputmode="numeric" pattern="[0-9]*" min="1" max="${isMl ? 2000 : 240}"
      placeholder="输入${isMl ? '奶量' : '时长'}" value="${esc(value)}" data-input="${inputName}"
      aria-label="自定义${isMl ? '奶量' : '时长'}" />
    <span>${isMl ? 'ml' : '分'}</span>
  </div>`;
};

const typeButtonsHTML = (type, action) => `
  <button data-action="${action}" data-type="formula" class="${type === 'formula' ? 'on' : ''}">奶粉</button>
  <button data-action="${action}" data-type="breast" class="${type === 'breast' ? 'on' : ''}">母乳</button>`;

const methodButtonsHTML = (method, action) => `
  <button data-action="${action}" data-method="nurse" class="${method === 'nurse' ? 'on' : ''}">亲喂</button>
  <button data-action="${action}" data-method="bottle" class="${method === 'bottle' ? 'on' : ''}">瓶喂</button>`;

const sideButtonsHTML = (side, action) =>
  SIDES.map(
    ([value, label]) => `<button data-action="${action}" data-side="${value}" class="${side === value ? 'on' : ''}">${label}</button>`
  ).join('');

const amountBlock = (prefix, value, custom, customValue) => `
  <div class="lbl">奶量 <span class="unit">ml</span></div>
  ${chipsHTML(QUICK, value, custom, `${prefix}amount`)}
  ${custom ? customInputHTML(customValue, `${prefix}custom`, 'ml') : ''}`;

const durationBlock = (prefix, value, custom, customValue, side) => `
  <div class="lbl">时长 <span class="unit">分钟</span></div>
  ${chipsHTML(QUICK_MINUTES, value, custom, `${prefix}minutes`)}
  ${custom ? customInputHTML(customValue, `${prefix}minutes-input`, 'min') : ''}
  <div class="lbl-row">
    <span class="lbl">侧</span>
    <div class="seg side">${sideButtonsHTML(side, `${prefix}side`)}</div>
  </div>`;

const timePickHTML = (ts, action, label) => `
  <button type="button" class="time-pick" data-action="${action}" aria-label="${label}">
    <span class="time-main num">${hhmm(ts)}</span>
    <span class="time-day">${dayLabel(ts)}</span>
    <span class="time-edit">改</span>
  </button>`;

function totals(list) {
  let formulaMl = 0;
  let bottleMl = 0;
  let nurseCount = 0;
  let nurseMinutes = 0;

  for (const record of list) {
    if (record.type === 'formula') formulaMl += record.amount;
    else if (record.method === 'nurse') {
      nurseCount += 1;
      nurseMinutes += record.minutes || 0;
    } else bottleMl += record.amount;
  }

  return { formulaMl, bottleMl, nurseCount, nurseMinutes };
}

/* ---------------- home ---------------- */

export function summaryHTML() {
  if (!allRecords().length) {
    return `
      <div class="sum-hero">
        <div class="sum-kicker">喂奶记录</div>
        <div class="sum-big empty">还没有记录</div>
        <div class="sum-meta">喂完奶，点下面的「记下这次」</div>
      </div>`;
  }

  const records = todayRecords();
  const last = lastRecord();
  const parts = last ? gapParts(last.time) : null;
  const sums = totals(records);

  const hero = parts
    ? `<div class="sum-big num">${parts.map(([value, unit]) => `<b>${value}</b><i>${unit}</i>`).join('')}</div>`
    : `<div class="sum-big num">刚刚</div>`;

  const lastMeta =
    last.type === 'formula'
      ? `奶粉 ${last.amount} ml`
      : last.method === 'nurse'
        ? `亲喂 ${last.minutes} 分钟 · ${sideName(last.side)}`
        : `母乳瓶喂 ${last.amount} ml`;

  const bits = [];
  if (sums.formulaMl) bits.push(`奶粉 <b>${sums.formulaMl}</b> ml`);
  if (sums.bottleMl) bits.push(`母乳瓶喂 <b>${sums.bottleMl}</b> ml`);
  if (sums.nurseCount) bits.push(`亲喂 <b>${sums.nurseCount}</b> 次 <b>${sums.nurseMinutes}</b> 分`);

  return `
    <div class="sum-hero">
      <div class="sum-kicker">距上次喂奶</div>
      ${hero}
      <div class="sum-meta num">${hhmm(last.time)} · ${lastMeta}</div>
    </div>
    <div class="sum-today">
      <div class="sum-line">今天 <b>${records.length}</b> 次</div>
      ${bits.length ? `<div class="sum-split num">${bits.join(' · ')}</div>` : ''}
    </div>`;
}

export function composerHTML() {
  const draft = state.draft;
  const showNow = Math.abs(Date.now() - draft.time) > 90000;
  const nurse = draft.type === 'breast' && draft.method === 'nurse';

  return `
    <div class="time-row">
      <span class="lbl">时间</span>
      <div class="time-actions">
        ${timePickHTML(draft.time, 'pick-time', '选择喂奶时间')}
        ${showNow ? '<button class="time-now" data-action="now">现在</button>' : ''}
      </div>
    </div>

    <div class="composer-fields">
      <div class="field-group">
        <div class="lbl">类型</div>
        <div class="seg">${typeButtonsHTML(draft.type, 'type')}</div>
        ${
          draft.type === 'breast'
            ? `<div class="lbl">方式</div><div class="seg">${methodButtonsHTML(draft.method, 'method')}</div>`
            : ''
        }
      </div>
      <div class="field-group">
        ${
          nurse
            ? durationBlock('', draft.minutes, draft.minutesCustom, draft.minutesValue, draft.side)
            : amountBlock('', draft.amount, draft.amountCustom, draft.amountValue)
        }
      </div>
    </div>

    <button class="primary" data-action="save">记下这次</button>
    ${allRecords().length ? '' : installHintHTML()}`;
}

export const recordRowHTML = (record) => {
  const nurse = record.type === 'breast' && record.method === 'nurse';
  const value = nurse
    ? `<b>${record.minutes}</b><i>分钟</i><em class="rec-side">${sideName(record.side)}</em>`
    : `<b>${record.amount}</b><i>ml</i>`;

  return `<li data-action="edit" data-id="${record.id}">
    <span class="rec-time num">${hhmm(record.time)}</span>
    <span class="rec-main num">${value}</span>
    <span class="rec-type ${record.type}">${KIND_LABEL[kindOf(record)]}</span>
    <svg class="rec-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
  </li>`;
};

export function listHTML() {
  const records = todayRecords();
  return `
    <div class="section-head"><h2>今天</h2></div>
    ${
      records.length
        ? `<ul class="recs">${records.map(recordRowHTML).join('')}</ul>`
        : `<div class="empty">今天还没有喂奶</div>`
    }`;
}

function installHintHTML() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (standalone || !ios) return '';
  return '<p class="install-hint">在 Safari 分享菜单里选「添加到主屏幕」，可全屏使用</p>';
}

/* ---------------- history ---------------- */

export function historyHTML() {
  const records = [...state.records.values()]
    .filter((r) => !r.deleted)
    .sort((a, b) => b.time - a.time);

  if (!records.length) {
    return `<section class="card"><div class="empty">还没有任何记录</div></section>`;
  }

  const groups = new Map();
  for (const record of records) {
    const key = dayKey(record.time);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }

  return [...groups.values()]
    .map((day) => {
      const sums = totals(day);
      const measured = sums.formulaMl + sums.bottleMl;
      const bits = [`${day.length} 次`];
      if (measured) bits.push(`${measured} ml`);
      if (sums.nurseMinutes) bits.push(`亲喂 ${sums.nurseMinutes} 分`);

      return `<section>
        <div class="day-head"><strong>${dayFullLabel(day[0].time)}</strong><span class="day-sum">${bits.join(' · ')}</span></div>
        <ul class="recs">${day.map(recordRowHTML).join('')}</ul>
      </section>`;
    })
    .join('');
}

/* ---------------- settings ---------------- */

export function settingsHTML() {
  const total = [...state.records.values()].filter((r) => !r.deleted).length;
  const pending = state.outbox.length;
  const status = state.syncing
    ? '同步中…'
    : pending
      ? `${pending} 条待上传`
      : state.syncError
        ? '离线，稍后自动同步'
        : '已同步';
  const last = state.lastSync ? `${dayLabel(state.lastSync)} ${hhmm(state.lastSync)}` : '—';

  return `
  <section class="card">
    <h2>同步</h2>
    <div class="kv"><span>状态</span><b>${status}</b></div>
    <div class="kv"><span>上次同步</span><b>${last}</b></div>
    <button class="secondary" data-action="sync">立即同步</button>
  </section>

  <section class="card">
    <h2>数据</h2>
    <div class="kv"><span>记录总数</span><b>${total} 条</b></div>
    <button class="secondary" data-action="export">导出 CSV</button>
    <p class="hint">记录先存在这台设备上，联网后自动同步到云端。另一台设备打开同一网址、输入同一个口令，就能看到同样的记录。</p>
  </section>

  <section class="card">
    <h2>口令</h2>
    <button class="secondary" data-action="open-passcode">更换口令</button>
    <button class="secondary" data-action="lock">锁定这台设备</button>
    <p class="hint">两台设备共用一个口令，由你自己设定。更换后，其他设备需要用新口令重新进入。</p>
  </section>

  <p class="version">奶记 v1.1</p>`;
}

/* ---------------- lock screen ---------------- */

export function lockHTML() {
  return `<div class="lock">
    <img src="/icons/icon-192.png" alt="奶记" />
    <h1>奶记</h1>
    <p class="tagline">喂奶，记一笔</p>
    <form data-action="unlock">
      <input type="password" name="token" placeholder="输入访问口令" autocomplete="current-password" autocapitalize="off" spellcheck="false" required />
      <button class="primary" type="submit">进入</button>
    </form>
    <p class="err" role="alert">${esc(state.authError || '')}</p>
  </div>`;
}

/* ---------------- time picker ---------------- */

const wheelItems = (count, selected, kind) =>
  Array.from(
    { length: count },
    (_, i) =>
      `<button type="button" class="wheel-item${i === selected ? ' on' : ''}" data-wheel-item="${kind}" data-index="${i}">${pad(i)}</button>`
  ).join('');

export function calendarGridHTML(picker) {
  const { y, m } = picker.view;
  const startWeekday = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const now = new Date();
  const todayTs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const selectedKey = dayKey(picker.day.getTime());

  const cells = [];
  for (let i = 0; i < startWeekday; i += 1) cells.push('<span class="cal-pad"></span>');

  for (let d = 1; d <= daysInMonth; d += 1) {
    const ts = new Date(y, m, d).getTime();
    const selected = dayKey(ts) === selectedKey;
    const isToday = ts === todayTs;
    const future = ts > todayTs;
    const hasRecords = picker.days.has(dayKey(ts));
    cells.push(
      `<button type="button" class="cal-day${selected ? ' on' : ''}${isToday ? ' today' : ''}" data-action="cal-day" data-ts="${ts}" ${
        future ? 'disabled' : ''
      }>${d}${hasRecords ? '<i></i>' : ''}</button>`
    );
  }

  // always render six weeks, so changing months never resizes the sheet
  while (cells.length < 42) cells.push('<span class="cal-pad"></span>');

  return cells.join('');
}

export function pickerHTML(picker) {
  if (!picker) return '';

  const now = new Date();
  const atCurrentMonth =
    picker.view.y > now.getFullYear() ||
    (picker.view.y === now.getFullYear() && picker.view.m >= now.getMonth());

  return `
      <div class="sheet-head"><h2 id="picker-title">喂奶时间</h2><button data-action="close-picker">取消</button></div>

      <div class="picker-value num" id="picker-value">${dateLabel(picker.day.getTime())} · ${pad(picker.hour)}:${pad(picker.minute)}</div>

      <div class="quick-times">
        <button type="button" data-action="quick" data-offset="0">现在</button>
        <button type="button" data-action="quick" data-offset="600000">10 分钟前</button>
        <button type="button" data-action="quick" data-offset="1800000">30 分钟前</button>
        <button type="button" data-action="quick" data-offset="3600000">1 小时前</button>
      </div>

      <div class="cal">
        <div class="cal-head">
          <button class="cal-nav" data-action="cal-prev" aria-label="上个月">‹</button>
          <div class="cal-title">${picker.view.y}年${picker.view.m + 1}月</div>
          <button class="cal-nav" data-action="cal-next" aria-label="下个月" ${atCurrentMonth ? 'disabled' : ''}>›</button>
        </div>
        <div class="cal-week"><span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span></div>
        <div class="cal-grid">${calendarGridHTML(picker)}</div>
      </div>

      <div class="wheels">
        <div class="wheel-band" aria-hidden="true"></div>
        <div class="wheel" data-wheel="hour" aria-label="小时">${wheelItems(24, picker.hour, 'hour')}</div>
        <span class="wheel-sep" aria-hidden="true">:</span>
        <div class="wheel" data-wheel="minute" aria-label="分钟">${wheelItems(60, picker.minute, 'minute')}</div>
      </div>

      <button class="primary" data-action="picker-done">完成</button>`;
}

/* ---------------- passcode ---------------- */

export function passcodeHTML() {
  return `
    <div class="sheet-head"><h2 id="passcode-title">更换口令</h2><button data-action="close-passcode">取消</button></div>
    <form class="passcode-form" data-form="passcode">
      <label class="field">
        <span>当前口令</span>
        <input type="password" name="current" autocomplete="current-password" autocapitalize="off" spellcheck="false" autofocus required />
      </label>
      <label class="field">
        <span>新口令</span>
        <input type="password" name="next" autocomplete="new-password" minlength="4" maxlength="64" autocapitalize="off" spellcheck="false" required />
      </label>
      <label class="field">
        <span>再输一次</span>
        <input type="password" name="confirm" autocomplete="new-password" autocapitalize="off" spellcheck="false" required />
      </label>
      <p class="form-error" role="alert"></p>
      <button class="primary" type="submit">保存新口令</button>
    </form>`;
}

/* ---------------- edit sheet ---------------- */

export function sheetHTML() {
  const sheet = state.sheet;
  if (!sheet) return '';
  const nurse = sheet.type === 'breast' && sheet.method === 'nurse';

  return `
      <div class="sheet-head"><h2 id="edit-title">编辑记录</h2><button data-action="close-sheet">取消</button></div>

      <div class="time-row">
        <span class="lbl">时间</span>
        ${timePickHTML(sheet.time, 'pick-sheet-time', '选择喂奶时间')}
      </div>

      <div class="lbl">类型</div>
      <div class="seg">${typeButtonsHTML(sheet.type, 's-type')}</div>

      ${
        sheet.type === 'breast'
          ? `<div class="lbl">方式</div><div class="seg">${methodButtonsHTML(sheet.method, 's-method')}</div>`
          : ''
      }

      ${
        nurse
          ? durationBlock('s-', sheet.minutes, sheet.minutesCustom, sheet.minutesValue, sheet.side)
          : amountBlock('s-', sheet.amount, sheet.amountCustom, sheet.amountValue)
      }

      <button class="primary" data-action="save-sheet">保存</button>
      <button class="danger" data-action="delete-record">删除这条</button>`;
}

