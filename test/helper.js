// Прогоняет диалог в заданное время Актобе.
import { handle, newSession } from '../src/bot.js';
import { toLocal } from '../src/time.js';

export const at = (hm, day = '2026-12-28') => toLocal(new Date(`${day}T${hm}:00+05:00`));
export function chat(hm = '15:00') {
  const s = newSession(), orders = [];
  let now = at(hm);
  return {
    s, orders,
    send: (text) => handle(s, text, now, (o) => orders.push(o)),
    setTime: (x) => { now = at(x); },
  };
}
