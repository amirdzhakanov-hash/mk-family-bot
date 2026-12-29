import test from 'node:test';
import assert from 'node:assert/strict';
import { chat } from './helper.js';
import { byId } from '../src/db.js';

const mix = 'донер микс', both = mix + ' и кола';
const pickup = mix + ' самовывоз к 19:00 каспи ничего больше';
const instead = 'а если вместо него куриный, сколько?';
const less = 'сколько выйдет если убрать колу?';
const items = c => c.s.cart?.items.map(i => [byId.get(i.id).name, i.qty]);

test('отказ от рекомендаций сохраняет выбранное блюдо и отключает добавки', () => {
  for (const t of ['лишнее не предлагай', 'не предлагай лишних блюд', 'мне не нужны рекомендации',
    'никаких допродаж', 'пожалуйста без лишних предложений', 'больше ничего не предлагай', 'без рекомендаций',
    'артық ештеңе ұсынба', 'не советуйте больше ничего']) {
    const c = chat();
    c.send(mix);
    const cart = structuredClone(c.s.cart);
    for (const m of [t, 'да', 'самовывоз']) {
      c.send(m);
      assert.deepEqual(c.s.cart, cart, t);
      assert.notEqual(c.s.pending, 'upsell', t);
    }
    assert.equal(c.s.pending, 'time', t);
    for (const m of ['19:00', 'каспи', 'да']) c.send(m);
    assert.deepEqual(c.orders.map(o => o.total), [3690], t);
  }
});

test('«лишнего» перед продуктом не означает отказ от рекомендаций', () => {
  for (const [text, name] of [['донер без лишнего лука', 'Донер бокс из говядины'], ['донер микс, без лишнего масла', 'Донер микс']]) {
    const c = chat();
    assert.doesNotMatch(c.send(text), /не нашёл/);
    assert.deepEqual(items(c), [[name, 1]]);
    assert.ok(!c.s.upsold);
  }
});

test('отказ от советов в середине оформления не добавляет напиток и не подтверждает заказ', () => {
  const c = chat();
  for (const m of [mix, 'да', 'самовывоз']) c.send(m);
  assert.equal(c.s.pending, 'upsell');
  c.send('мне не нужны рекомендации');
  assert.equal(c.s.pending, 'time');
  for (const m of ['19:00', 'каспи', 'лишнее не предлагай']) c.send(m);
  assert.equal(c.s.pending, 'confirm');
  assert.deepEqual(items(c), [['Донер микс', 1]]);
  assert.equal(c.orders.length, 0);
});

test('после расчёта замены меняется только названное блюдо, заказ требует отдельного подтверждения', () => {
  const c = chat();
  c.send(pickup);
  const order = structuredClone(c.s.order);
  assert.match(c.send(instead), /2 890 ₸/);
  assert.deepEqual(items(c), [['Донер микс', 1]]);
  assert.match(c.send('да, замени'), /2 890 ₸/);
  assert.deepEqual(items(c), [['Донер из курицы', 1]]);
  assert.deepEqual(c.s.order, order);
  assert.equal(c.s.pending, 'confirm');
  assert.equal(c.orders.length, 0);
  c.send('да');
  assert.deepEqual(c.orders.map(o => o.total), [2890]);
});

test('«тогда убери» относится к позиции из расчёта', () => {
  for (const m of ['да, убери', 'тогда убери', 'убери её', 'иә, алып таста']) {
    const c = chat();
    c.send(both);
    const cart = structuredClone(c.s.cart);
    assert.match(c.send(less), /3 690 ₸/);
    assert.deepEqual(c.s.cart, cart);
    c.send(m);
    assert.deepEqual(items(c), [['Донер микс', 1]], m);
    assert.equal(c.orders.length, 0);
  }
});

test('после другого вопроса, при несоответствии команды или нескольких порциях бот уточняет', () => {
  for (const seq of [[both, less, 'да, замени'], [both, less, 'что в заказе?', 'тогда убери'],
    [both, less, 'сколько набежало?', 'тогда убери'], [pickup, instead, 'да, замени?'],
    ['донер микс и две колы', less, 'да, убери']]) {
    const c = chat();
    c.send(seq[0]);
    const cart = structuredClone(c.s.cart);
    const reply = seq.slice(1).map(t => c.send(t)).at(-1);
    assert.deepEqual(c.s.cart, cart, seq.join(' → '));
    assert.match(reply, /уточните|напишите|сколько|что убрать/i);
    assert.equal(c.orders.length, 0);
  }
});
