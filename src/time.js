// Время считаем в «местных минутах» Актобе (UTC+5) от начала эпохи: сутки = 1440.
import { delivery, restByName } from './db.js';

export const DAY = 1440;
export const toLocal = (date) => Math.floor(date.getTime() / 60000) + 300;
const pad = (n) => String(n).padStart(2, '0');
export const clock = (t) => `${pad(Math.floor((t % DAY) / 60))}:${pad(t % 60)}`;
export const dayOf = (t) => Math.floor(t / DAY);
export function when(t, now, lang) {
  const d = dayOf(t) - dayOf(now);
  if (d === 0) return clock(t);
  const date = new Date(t * 60000);
  const dm = `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}`;
  return d === 1 ? (lang === 'kk' ? `ертең (${dm}) ${clock(t)}` : `завтра (${dm}) в ${clock(t)}`) : `${dm} ${clock(t)}`;
}

const mins = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const LEAD = delivery.min_minutes, D_OPEN = mins(delivery.opens), D_CLOSE = mins(delivery.closes);

// Окна, когда заказ может быть готов: кухне нужно LEAD минут после открытия.
function* windows(rest, mode, now, branch) {
  for (let d = dayOf(now) - 1; d <= dayOf(now) + 2; d++) {
    for (const [i, b] of restByName.get(rest).branches.entries()) {
      if (branch != null && branch !== i) continue;
      let lo = d * DAY + b.open + LEAD, hi = d * DAY + b.close;
      if (mode === 'delivery') { lo = Math.max(lo, d * DAY + D_OPEN); hi = Math.min(hi, d * DAY + D_CLOSE); }
      if (lo <= hi) yield [lo, hi];
    }
  }
}
/** Можно ли выполнить заказ ровно к моменту t. */
export function canServe(rest, mode, t, now, branch) {
  if (t < now + LEAD) return false;
  for (const m of mode ? [mode] : ['delivery', 'pickup'])
    for (const [lo, hi] of windows(rest, m, now, branch)) if (t >= lo && t <= hi) return true;
  return false;
}
/** Ближайшее реальное время, не раньше from. */
export function earliest(rest, mode, now, from = 0, branch) {
  const start = Math.ceil(Math.max(now + LEAD, from) / 5) * 5;
  let best = Infinity;
  for (const m of mode ? [mode] : ['delivery', 'pickup'])
    for (const [lo, hi] of windows(rest, m, now, branch)) { const t = Math.max(start, lo); if (t <= hi && t < best) best = t; }
  return best === Infinity ? null : best;
}
/** Успеет ли ресторан в ближайшее время (то есть принимает ли заказы сейчас). */
export const servesNow = (rest, mode, now) => { const t = earliest(rest, mode, now); return t != null && t <= now + LEAD + 5; };
export const hoursText = (rest) => restByName.get(rest).branches.map((b) => `${b.opens}–${b.closes}${restByName.get(rest).branches.length > 1 ? ` (${b.address})` : ''}`).join(', ');
