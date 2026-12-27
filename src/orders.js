// Что видит менеджер: заказы, запросы гостей и вопросы. Файлы простые и временные: на бесплатном хостинге они очищаются при перезапуске.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { norm, stem } from './text.js';

const open = (name, empty) => {
  const file = join(process.env.DATA_DIR || join(import.meta.dirname, '../data'), `${name}.json`), data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : empty;
  return [data, () => writeFileSync(file, JSON.stringify(data, null, 1))];
};
const [orders, keepOrders] = open('orders', []);
const [asks, keepAsks] = open('requests', { wish: [], missing: [], question: [] }); // wish и missing: [текст, сколько раз]
const alike = (s) => norm(s).split(' ').map(stem).join(' '); // «паэлья» и «паэлью» — один запрос
const noPhones = (s) => s.replace(/\+?\d(?:[\s()-]*\d){9,}/g, '[номер скрыт]'); // телефоны гостей не храним

export function saveOrder(order, user) {
  const id = (orders.at(-1)?.id ?? 0) + 1;
  orders.push({ id, createdAt: new Date().toISOString(), user, ...order, address: noPhones(order.address), notes: order.notes.map(noPhones) });
  if (orders.length > 500) orders.shift(); // храним последние
  keepOrders();
  return id;
}

/** kind: wish — что просят, missing — чего не нашлось, question — вопрос оператору. */
export function saveAsk(kind, text, user) {
  const list = asks[kind];
  if (kind === 'question') { list.unshift({ at: new Date().toISOString(), user, text: noPhones(text) }); list.length = Math.min(list.length, 100); } else {
    const row = list.find(([t]) => alike(t) === alike(text));
    if (row) row[1]++; else if (list.length < 1000) list.push([text, 1]);
  }
  keepAsks();
}

/** Без ключа оператора панель открыта для показа: адреса, пожелания и вопросы гостей в ней скрыты. */
export function panel(full) {
  const top = (list) => [...list].sort((a, b) => b[1] - a[1]).slice(0, 15);
  const guest = (user) => full && { guest: user.slice(-4) }; // метка, чтобы связать вопрос и заказ одного гостя
  const show = ({ user, ...o }) => ({ ...o, ...guest(user), channel: user.startsWith('wa:') ? 'WhatsApp' : 'веб-чат', ...(!full && { address: o.mode === 'delivery' ? 'адрес скрыт' : o.address, notes: o.notes.length ? ['пожелания скрыты'] : [] }) });
  return { full, orders: [...orders].reverse().map(show), wish: top(asks.wish), missing: top(asks.missing), questions: full ? asks.question.map(({ at, user, text }) => ({ at, text, ...guest(user) })) : asks.question.length };
}
