// Панель ресторана: что видит менеджер с ключом и что видит любой посетитель.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { at } from './helper.js';
import { handle, newSession } from '../src/bot.js';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'mk-family-')); // настоящие заказы не трогаем
const { panel, saveAsk, saveOrder } = await import('../src/orders.js');
test.after(() => rmSync(process.env.DATA_DIR, { recursive: true }));
const guest = (user, ...messages) => { const s = newSession(); for (const m of messages) handle(s, m, at('15:00'), (o) => saveOrder(o, user), (kind, text) => saveAsk(kind, text, user)); };

test('панель: заказы, частые запросы и чего не нашли; личное видно только с ключом', () => {
  guest('web:guest-1', 'паэлья есть?'); guest('web:guest-2', 'хочу паэлью'); guest('web:guest-3', 'донер', 'донер'); guest('web:guest-4', 'шаурма бар ма', 'есть бабушкина запеканка тётя Валя соседка?');
  guest('web:guest-5', 'у меня аллергия на арахис, тел 8 701 123 45 67');
  guest('wa:1a2b', 'Донер микс без кинзы', 'Доставка по городу к 19:00, картой', 'нет', 'Вымышленная 25, +7 701 123 45 67', 'да');
  const open = panel(false), full = panel(true), seen = JSON.stringify(open);
  assert.deepEqual(open.missing[0], ['паэлья', 2], 'разные формы слова — один запрос'); assert.deepEqual(open.wish[0], ['донер', 2], 'повтор в одном разговоре не считаем');
  assert.equal(open.orders.length, 1); assert.equal(open.orders[0].channel, 'WhatsApp'); assert.equal(open.questions, 1);
  assert.doesNotMatch(seen, /[Вв]аля|Вымышленная|кинзы|арахис|1a2b|guest|701/);
  assert.equal(full.orders[0].address, 'Вымышленная 25', 'телефон в заказ не попадает'); assert.ok(full.orders[0].notes.includes('без кинзы')); assert.match(full.questions[0].text, /арахис/);
  assert.equal(full.questions[0].guest, 'st-5', 'вопрос можно связать с гостем'); assert.equal(full.orders[0].guest, '1a2b');
  assert.doesNotMatch(readFileSync(join(process.env.DATA_DIR, 'requests.json'), 'utf8') + readFileSync(join(process.env.DATA_DIR, 'orders.json'), 'utf8'), /123.?45.?67/, 'телефоны не храним');
});

test('страницы не объявляют имён, занятых браузером: из-за «const top» панель вечно показывала «Загружаю…»', () => {
  for (const page of ['index.html', 'operator.html']) {
    const code = readFileSync(new URL(`../public/${page}`, import.meta.url), 'utf8').match(/<script>([\s\S]*)<\/script>/)[1];
    assert.doesNotMatch(code, /^(?:const|let|class|function) (?:[^;\n]*?, )?(?:top|window|document|location)(?= ?[=({])/m, page);
  }
});
