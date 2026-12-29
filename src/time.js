// Время считаем в «местных минутах» Актобе (UTC+5) от начала эпохи: сутки = 1440.
import { delivery, restByName } from './db.js';

export const DAY = 1440;
export const toLocal = (date) => Math.floor(date.getTime() / 60000) + 300;
const pad = (n) => String(n).padStart(2, '0');
export const clock = (t) => `${pad(Math.floor((t % DAY) / 60))}:${pad(t % 60)}`;
export const dayOf = (t) => Math.floor(t / DAY);
export const weekday = (day) => (day + 3) % 7; // понедельник — 0
export const dateOf = (t) => { const d = new Date(t * 60000); return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}`; };
export function when(t, now, lang) {
  const d = dayOf(t) - dayOf(now);
  if (d === 0) return clock(t);
  const dm = dateOf(t), week = (lang === 'kk' ? 'дс сс ср бс жм сб жс' : 'пн вт ср чт пт сб вс').split(' ')[weekday(dayOf(t))];
  return `${d === 1 ? `${lang === 'kk' ? 'ертең' : 'завтра'} (${dm})` : `${dm} (${week})`}${lang === 'kk' ? '' : ' в'} ${clock(t)}`;
}

/** Что гость сказал о времени: «завтра (29.12) в 18:30», а если назван только день или часть дня — «завтра (29.12), не раньше 18:00». */
export function wished({ at, from }, now, lang) {
  if (at || !from) return at ? when(at, now, lang) : '';
  const kk = lang === 'kk', day = when(from, now, lang).replace(/( в)? ?\d\d:\d\d$/, ''), part = from % DAY > 300; // 05:00 ставим, когда часть дня не названа
  return `${day || (part ? '' : kk ? 'бүгін' : 'сегодня')}${part ? `${day && ', '}${kk ? `${clock(from)}-ден ерте емес` : `не раньше ${clock(from)}`}` : ''}`;
}

const mins = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const LEAD = delivery.min_minutes, D_OPEN = mins(delivery.opens), D_CLOSE = mins(delivery.closes);

// Окна, когда заказ может быть готов: кухне нужно LEAD минут после открытия.
function* windows(rest, mode, around, branch) {
  for (let d = dayOf(around) - 1; d <= dayOf(around) + 2; d++) {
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
    for (const [lo, hi] of windows(rest, m, t, branch)) if (t >= lo && t <= hi) return true;
  return false;
}
/** Ближайшее реальное время, не раньше from. */
export function earliest(rest, mode, now, from = 0, branch) {
  const start = Math.ceil(Math.max(now + LEAD, from) / 5) * 5;
  let best = Infinity;
  for (const m of mode ? [mode] : ['delivery', 'pickup'])
    for (const [lo, hi] of windows(rest, m, start, branch)) { const t = Math.max(start, lo); if (t <= hi && t < best) best = t; }
  return best === Infinity ? null : best;
}
/** Успеет ли ресторан в ближайшее время (то есть принимает ли заказы сейчас). */
export const servesNow = (rest, mode, now) => { const t = earliest(rest, mode, now); return t != null && t <= now + LEAD + 5; };
/** Возьмёт ли ресторан заказ: к названному часу, в названный день, а если время не названо — сейчас. */
export const takes = (rest, mode, { at, from }, now) => (at ? canServe(rest, mode, at, now) : from ? (earliest(rest, mode, now, from) ?? Infinity) < from + DAY : servesNow(rest, mode, now));
/** Открыт ли сейчас хотя бы один филиал: ночная смена началась вчера. */
export const isOpen = (rest, now) => restByName.get(rest).branches.some((b) => [0, DAY].some((d) => now % DAY + d >= b.open && now % DAY + d < b.close));
export const hoursText = (rest) => restByName.get(rest).branches.map((b) => `${b.opens}–${b.closes}${restByName.get(rest).branches.length > 1 ? ` (${b.address})` : ''}`).join(', ');
