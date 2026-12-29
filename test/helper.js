// Прогоняет диалог в заданное время Актобе.
import { handle, newSession } from '../src/bot.js';
import { toLocal } from '../src/time.js';

export const at = (hm, day = '2026-12-28') => toLocal(new Date(`${day}T${hm}:00+05:00`));
export function chat(hm = '15:00') {
  const s = newSession(), orders = [], asks = []; // asks — вопросы, переданные оператору
  let now = at(hm);
  return {
    s, orders, asks,
    send: (text) => handle(s, text, now, (o) => orders.push(o), (kind, q) => kind === 'question' && asks.push(q)),
    setTime: (x) => { now = at(x); },
  };
}
