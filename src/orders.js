// Заказы для оператора. Файл простой и временный: на бесплатном хостинге он очищается при перезапуске.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../data/orders.json', import.meta.url);
const orders = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : [];

export function saveOrder(order, user) {
  const id = (orders.at(-1)?.id ?? 0) + 1;
  orders.push({ id, createdAt: new Date().toISOString(), user, ...order });
  if (orders.length > 500) orders.shift(); // храним последние
  writeFileSync(FILE, JSON.stringify(orders, null, 1));
  return id;
}
export const listOrders = () => [...orders].reverse();
