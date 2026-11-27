const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const DAY_MS = 86400000;

export const pad = (n) => String(n).padStart(2, '0');

export const dayKey = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const hhmm = (ts) => {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const dateLabel = (ts) => {
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${WEEK[d.getDay()]}`;
};

/** Short label for the time chip: 今天 / 昨天 / 11月25日 周二 */
export const dayLabel = (ts) => {
  const k = dayKey(ts);
  if (k === dayKey(Date.now())) return '今天';
  if (k === dayKey(Date.now() - DAY_MS)) return '昨天';
  return dateLabel(ts);
};

/** Long label for history headers: 今天 · 11月26日 周四 */
export const dayFullLabel = (ts) => {
  const k = dayKey(ts);
  if (k === dayKey(Date.now())) return `今天 · ${dateLabel(ts)}`;
  if (k === dayKey(Date.now() - DAY_MS)) return `昨天 · ${dateLabel(ts)}`;
  return dateLabel(ts);
};

export const typeLabel = (type) => (type === 'breast' ? '母乳' : '奶粉');

/** Elapsed time since `ts` as [[value, unit], ...]; null means "刚刚". */
export function gapParts(ts) {
  const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (seconds < 60) return null;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return [[minutes, '分钟']];
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? [[hours, '小时'], [minutes % 60, '分']] : [[hours, '小时']];
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? [[days, '天'], [rest, '小时']] : [[days, '天']];
}

export const esc = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const uid = () => crypto.randomUUID();

let toastTimer = 0;

export function toast(message, options = {}) {
  document.querySelectorAll('.toast').forEach((el) => el.remove());

  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-atomic', 'true');

  const text = document.createElement('span');
  text.textContent = message;
  el.appendChild(text);

  const dismiss = () => {
    el.style.transition = 'opacity .25s ease';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 280);
  };

  if (options.action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = options.action;
    button.addEventListener('click', () => {
      dismiss();
      options.onAction?.();
    });
    el.appendChild(button);
  }

  document.body.appendChild(el);

  // keep the toast (and its undo button) on screen while it holds focus
  const schedule = () => {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(dismiss, options.duration || 1800);
  };
  el.addEventListener('focusin', () => clearTimeout(toastTimer));
  el.addEventListener('focusout', (event) => {
    if (!el.contains(event.relatedTarget)) schedule();
  });

  schedule();
}
