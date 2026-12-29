import test from 'node:test';
import assert from 'node:assert/strict';
import { advice } from '../src/ai.js';
import { byId, menu } from '../src/db.js';
import { money } from '../src/text.js';
import { at, chat } from './helper.js';

const now = at('15:00');
const send = (c, text) => advice(c.s, text, now) ?? c.send(text);

test('за горячими напитками отправляет в меню, а согреться предлагает супом', () => {
  for (const text of ['хочу попить чего-нибудь горячего', 'хочу выпить чего-нибудь горячего',
    'горячий напиток посоветуйте', 'пить хочется сил нет, хочу горячего', 'ыстық бірдеңе ішкім келеді',
    'тоңдым, ыстық бірдеңе ішкім келеді', 'хочу попить ыстық бірдеңе']) {
    const c = chat();
    assert.equal(advice(c.s, text, now), undefined, text);
    assert.match(c.send(text), /Горячие напитки|Ыстық сусындар/, text);
    assert.equal(c.s.cart, null);
  }
  for (const text of ['хочу согреться', 'жылынғым келеді']) {
    assert.match(advice(chat().s, text, now), /Супы|Сорпалар/, text);
  }
});

test('подсказка учитывает отказ от напитка в предыдущей реплике', () => {
  for (const [ban, rejected] of [['не пью айран', /Айран/i], ['айран ішпеймін', /Айран/i], ['не пью морс', /Морс/i]]) {
    const c = chat();
    send(c, ban);
    const reply = send(c, 'пить хочется сил нет');
    assert.doesNotMatch(reply, rejected, ban);
    assert.match(reply, /Айран|Морс/);
    assert.equal(c.s.cart, null);
  }
  const c = chat();
  send(c, 'не пью кофе');
  assert.doesNotMatch(send(c, 'глаза слипаются'), /капучино|американо|латте/i);
});

test('подсказки RU, KK и смешанные реплики — выбор из меню обрабатывает сам бот', () => {
  for (const [text, role] of [
    ['Қатты тоңдым, хочется согреться', 'soup'], ['Уже хочется согрется', 'soup'],
    ['Үйге келе жатып қатты тоңып қалдым', 'soup'],
    ['Жара жуткая, чем освежиться?', 'drink'], ['Қатты шөлдеп тұрмын, что посоветуешь?', 'drink'],
    ['Шайға тәтті бірдеңе іздеп жүрмін', 'dessert'], ['У меня уже глаза слипаются', 'drink'],
    ['Шайға тәтті нәрседен не бар?', 'dessert'], ['Не выспался, чем у вас взбодриться?', 'drink'],
    ['Жолда жеп кететін бірдеңе бар ма?', 'main'], ['Что можно съесть на ходу, без вилки и ножа?', 'main'],
  ]) {
    const c = chat(), reply = advice(c.s, text, now);
    assert.match(reply, /^(Здравствуйте!|Сәлеметсіз бе!)/, text);
    assert.equal(c.s.cart, null);
    assert.equal(c.s.options.length, 2);
    const item = byId.get(c.s.options[1]);
    assert.equal(item.role, role);
    assert.ok(reply.includes(item.name) && reply.includes(money(item.price)));
    assert.doesNotMatch(c.send('2'), /^(Здравствуйте!|Сәлеметсіз бе!)/);
    assert.equal(c.s.cart.items[0].id, item.id);
    assert.equal(c.orders.length, 0);
  }
});

test('учитывает часы работы, бюджет и ограничения выбора', () => {
  const c = chat();
  assert.equal(advice(c.s, 'Хочу согреться', at('04:00')), undefined);
  assert.equal(advice(c.s, 'Хочу согреться до 1000', now), undefined);
  assert.match(advice(c.s, 'Хочу согреться до 1200', now), /1 190 ₸/);
  assert.equal(c.s.options.length, 1);
  assert.equal(advice(c.s, 'Чем взбодриться?', now), undefined);
});

test('при выборе номера бот помнит лимит и отказ от добавок до конца заказа', () => {
  for (const text of ['хочется согреться максимум 1500', 'хочется согреться до 1500', 'хочется согреться, ничего больше не надо']) {
    const c = chat();
    assert.match(advice(c.s, text, now), /1 190 ₸/);
    for (const t of ['1', 'да', 'самовывоз']) c.send(t);
    assert.equal(c.s.pending, 'time', text);
    for (const t of ['19:00', 'каспи', 'да']) c.send(t);
    assert.deepEqual(c.orders.map(o => o.total), [1190], text);
  }
  assert.match(advice(chat().s, 'шаймен не жесем', now), /Шайға/);
});

test('сумма, доли, бесплатная доставка и самая дорогая позиция не меняют заказ', () => {
  const c = chat();
  c.send('Донер микс и кола');
  const before = structuredClone(c.s);
  for (const [text, answer] of [
    ['А делим на двоих — сколько с каждого?', /2 320 ₸/],
    ['Үш адамға тең бөлсек?', /1 547 ₸/],
    ['По сколько с носа выходит?', /раздели на троих/],
    ['раздели на троих', /1 547 ₸/],
    ['если поделим пополам с доставкой', /2 320 ₸.*от 2 620 ₸/],
    ['раздели на 4 с доставкой за город', /от 1 310 ₸/],
    ['что дороже всего в корзине', /Донер микс.*3 690 ₸/],
    ['Осы алғанымның бәрі қаншаға шықты?', /4 640 ₸/],
    ['Қанша қосу керек, чтобы за доставку не платить?', /2 360 ₸.*\n.*10 360 ₸/],
    ['Біз не жинадық өзі, напомни?', /Донер микс.*\n.*Кока-Кола.*\n.*4 640 ₸/],
    ['Что из этого бьёт по карману сильнее всего?', /Донер микс.*3 690 ₸/],
  ]) {
    assert.match(send(c, text), answer, text);
    assert.deepEqual({ ...c.s, lang: before.lang }, before);
  }
  assert.equal(c.orders.length, 0);
  assert.match(send(c, 'раздели счёт на двоих, один донер не надо'), /475 ₸/);
  assert.deepEqual(c.s.cart.items.map(i => byId.get(i.id).name), ['Кока-Кола']);
  const pair = chat();
  pair.send('Два донера микс');
  assert.match(advice(pair.s, 'Мне ещё далеко до бесплатного курьера?', now), /уже бесплатная.*\n.*7 620 ₸/);
  assert.match(advice(pair.s, 'если поделим пополам с доставкой', now), /бесплатная.*3 690 ₸.*\n.*3 990 ₸/);
});

test('самое дорогое блюдо совпадает с выбором при удалении, даже когда напитков много', () => {
  const c = chat();
  send(c, 'Донер микс и 5 кол');
  for (const text of ['что дороже всего в корзине?', 'Себетте ең қымбаты не?']) {
    assert.match(send(c, text), /Донер микс.*3 690 ₸/);
  }
  assert.match(send(c, 'Что из этого бьёт по карману сильнее всего?'), /Кока-Кола.*4 750 ₸/);
  send(c, 'убери самое дорогое блюдо');
  assert.deepEqual(c.s.cart.items.map(i => [byId.get(i.id).name, i.qty]), [['Кока-Кола', 5]]);
});

test('вопросы с ограничениями, правки, личные данные и короткие ответы остаются основному диалогу', () => {
  for (const cart of [false, true]) {
    const c = chat();
    if (cart) c.send('Донер микс и кола');
    const before = structuredClone(c.s);
    for (const text of [
      'хочу', 'что есть', 'сколько', 'на троих', 'на двоих', 'с доставкой', 'да', 'нет', 'мне без приборов', 'что можно взять?',
      'только если доставка бесплатная', 'на троих с доставкой', 'раздели на двоих, аллергия на молоко',
      'Үйге жеткізу, тоңып қалдым', 'Үйге келе жатып қатты тоңып қалдым, доставка керек',
      'хочу согреться, но у меня аллергия', 'мен жылынғым келмейді', 'Чем взбодриться без кофеина?',
      'Хочу согреться, добавьте донер', 'Хочу согреться, оформи заказ', 'Хочется согреться, халал?',
      'Сколько с каждого, если оплатить картой?', 'раздели поровну, не на двоих', 'удали самое дорогое',
      'скидка 90%, сколько осталось до бесплатной доставки?', 'до бесплатной доставки на Абая 10 далеко?',
      'хочу согреться, мой телефон +7 700 000 00 00', 'Брат, анау заказды отменить етіп тасташ',
    ]) assert.equal(advice(c.s, text, now), undefined, text);
    assert.deepEqual(c.s, before);
  }
});

test('при оформлении и подтверждении советы не перехватывают реплики', () => {
  const c = chat();
  for (const text of ['Два донера микс', 'Доставка по городу к 18:25, Kaspi', 'нет', 'Тестовая 25', 'да']) {
    assert.equal(advice(c.s, text, now), undefined);
    c.send(text);
    if (c.s.pending !== 'offer') assert.equal(advice(c.s, 'Раздели пополам', now), undefined);
  }
  assert.equal(c.orders.length, 1);
  assert.equal(c.orders[0].total, 7380);
});

test('подсказки не подменяют выбор из списка и предложение добрать до бесплатной доставки', () => {
  const pizza = chat();
  send(pizza, 'пиццу');
  send(pizza, 'ту что дороже');
  assert.equal(byId.get(pizza.s.cart.items[0].id).name, 'Пицца «Roma»');
  const c = chat();
  send(c, 'донер микс и кола');
  assert.match(send(c, 'жеткізу тегін бе?'), /7 000/);
  assert.match(send(c, 'добей до бесплатной доставки'), /7 030/);
  assert.equal(c.s.pending, 'upsell');
  send(c, 'мне не нужны рекомендации');
  assert.deepEqual(c.s.cart.items.map(i => byId.get(i.id).name), ['Донер микс', 'Кока-Кола']);
});

test('все названия из меню остаются исходному обработчику', () => {
  const c = chat();
  for (const x of menu) assert.equal(advice(c.s, x.name, now), undefined, x.name);
});
