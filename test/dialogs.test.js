// Диалоги, на которых бот ошибался: вопрос не меняет заказ, просьба не теряется, адрес и время записаны верно.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chat } from './helper.js';
import { byId } from '../src/db.js';

const CART = ['донер микс и кола'], ZONE = [...CART, 'доставка по городу'], ADDRESS = [...ZONE, 'нет'], TIME = [...ADDRESS, 'Тестовая 25'], READY = [...TIME, '19:00', 'каспи'], SENT = [...READY, 'да'];
const BOTH = '1×Донер микс, 1×Кока-Кола';
const go = (before, ...messages) => {
  const c = chat(); let r; for (const m of [...before, ...messages]) r = c.send(m);
  return { r, c, s: c.s, o: c.s.order, cart: (c.s.cart?.items ?? []).map((i) => `${i.qty}×${byId.get(i.id).name}`).join(', ') };
};

test('первый ответ: приветствие один раз, в начале и на языке гостя', () => {
  assert.match(go([], 'привет').r, /^Здравствуйте! 👋 Рад[^]*Қазақша/); assert.match(go([], 'сәлем').r, /^Сәлеметсіз бе! 👋[^]*по-русски/);
  assert.match(go([], 'Сәлем! Хочу что-нибудь азиатское, нас двое, до 7 000 ₸').r, /^Здравствуйте!\n\nСоветую Wok Point/);
  const late = go([], 'мне бы к 15:30'); assert.match(late.r, /^Здравствуйте! 👋/); assert.equal(late.r.match(/Здравствуйте/g).length, 1);
  assert.doesNotMatch(go(CART, 'да').r, /Здравствуйте/);
  for (const m of ['азиатское на двоих до 7 000', 'екі адамға азия тағамы, 7 мыңға дейін']) { const t = go([], m); assert.equal(t.s.want.budget, 7000, m); assert.ok(t.cart, m); } // примеры из приветствия работают
  const web = chat(); web.s.greeted = true; assert.match(web.send('привет'), /^Здравствуйте! 😊\n\nЧто хочется/); // страница веб-чата уже поздоровалась
  for (const m of ['привезли холодное', 'тамақ келмеді']) { const t = go([], m); assert.doesNotMatch(t.r, /👋/, m); assert.match(t.r, /оператор/, m); }
});

test('после отправки слово «новый» не теряет отмену и вопрос о заказе', () => {
  for (const m of ['отмените мой новый заказ', 'где мой новый заказ?', 'это не новый заказ, хочу отменить']) assert.match(go(SENT, m).r, /№ 1/, m);
});

test('адрес: записан сам адрес, а заказ или сумма не становятся адресом', () => {
  for (const [before, m, address] of [
    [CART, 'Абая 10 кв 5', 'Абая 10 кв 5'], [[...CART, 'самовывоз'], 'лучше доставка на Абилкайыр хана 67 кв 5', 'Абилкайыр хана 67 кв 5'], [[...CART, 'доставка'], 'маған Абая 10-ға', 'Абая 10'], [[...CART, 'доставка'], 'Абая 10', 'Абая 10'],
    [CART, 'Абая 25, позвоните, как приедет курьер', 'Абая 25'], [ADDRESS, 'по городу, Абая 10, кв 5', 'Абая 10, кв 5'], [ADDRESS, 'қала ішінде, Абай 10', 'Абай 10'], [TIME, 'Тестовая 25 емес, Мәңгілік ел 5', 'Мәңгілік ел 5'],
  ]) {
    const t = go(before, m); assert.equal(t.o.address, address, m); assert.equal(t.o.mode, 'delivery', m); assert.equal(t.cart, BOTH, m); assert.doesNotMatch(t.r, /Не понял|түсініксіз|не нашёл/, m);
  }
  for (const [m, cart] of [['плов на 4 человек', '4×Плов чайханский'], ['маған донер ащы емес 4 мың', '1×Донер микс'], ['менде 3000 ғана бар бірдеңе таңдап берш', BOTH]]) {
    const t = go(ADDRESS, m); assert.equal(t.o.address, undefined, m); assert.equal(t.cart, cart, m);
  }
  assert.equal(go([], 'мне на двоих 2 донера').o.mode, undefined);
  const hall = go(['плов чайханский'], 'өзім алып кетемін Әбілқайыр хан 67'); // 67 — дом филиала, а не порции
  assert.equal(hall.cart, '1×Плов чайханский'); assert.equal(hall.o.mode, 'pickup');
});

test('вопрос и просьба для ребёнка не меняют корзину', () => {
  for (const [m, answer] of [['если убрать колу, сколько выйдет?', /3 690/], ['мне хватит 3000 на бургер?', /Добавить в заказ/], ['5000 хватит на донер и айран?', /уже 1/], ['ребенку не острое', /неострое/], ['замени донер на другое', /На что заменить/]]) {
    const t = go(CART, m); assert.equal(t.cart, BOTH, m); assert.match(t.r, answer, m);
  }
  assert.equal(go([], 'лагман до 4000 порция').cart, '1×Лагман по-узбекски'); // 4000 — цена, а не порции
  const cash = go(CART, 'наличными, дам 20000');
  assert.equal(cash.cart, BOTH); assert.equal(cash.s.want.budget, undefined); assert.deepEqual(cash.o.notes, ['дам 20000']);
});

test('«кроме донера» — другое блюдо, «кроме донера ничего» — только донер', () => {
  for (const m of ['что-нибудь кроме донера', 'на двоих до 10000 кроме донера', 'донерден басқа бірдеңе', 'екі адамға донерден басқа бірдеңе, 10 мың, ащы емес']) for (const before of [CART, READY]) {
    const t = go(before, m); assert.ok(t.cart, m); assert.doesNotMatch(t.cart, /Донер|^\d+×Кока-Кола$/, m);
  }
  for (const m of ['кроме донера ничего не надо', 'мне ничего не нужно, кроме донера', 'донерден басқа ештеңе керек емес']) assert.equal(go(CART, m).cart, '1×Донер микс', m);
  assert.doesNotMatch(go(CART, 'замени донер на другое', 'другой вариант').cart, /Донер/);
  assert.match(go(CART, 'бізге үш донер әкеліп бере аласыз ба').cart, /^3×Донер микс/);
});

test('невозможные день и время: одна причина и ближайшее время, блюдо не теряется', () => {
  const soon = go([], 'донер микс к 15:30');
  assert.match(soon.r, /К 15:30 не успеем/); assert.equal(soon.r.match(/16:00/g).length, 1); assert.equal(soon.cart, '1×Донер микс'); assert.equal(soon.s.at, null);
  const never = go([], 'донер микс 31 февраля в 19:00');
  assert.match(never.r, /Не бывает «31 февраля»/); assert.equal(never.cart, '1×Донер микс');
  assert.equal(go([], 'на троих до 15000 не острое', 'гостей на один меньше').s.want.people, 2);
  for (const [m, clock] of [['ну давайте 8', 20], ['где-то 7', 19], ['кешке 7', 19], ['жумыстан кейин 6 да', 18], ['19 болсын', 19], ['без пятнадцати восемь', 19.75], ['к без двадцати восемь', 19 + 40 / 60], ['без четверти девять', 20.75]]) {
    const t = go(TIME, m); assert.equal(Math.round(t.o.time % 1440), Math.round(clock * 60), m); assert.equal(t.o.address, 'Тестовая 25', m); assert.equal(t.cart, BOTH, m);
  }
});

test('весь заказ одной фразой: блюда перечислены один раз, до отправки нужно «да»', () => {
  const t = go([], 'два донера микс, доставка по городу, адрес Тестовая 25 кв 3, к 19:00, оплата Kaspi, ничего больше не нужно');
  assert.equal(t.s.pending, 'confirm'); assert.equal(t.r.match(/Донер микс/g).length, 1); assert.equal(t.c.orders.length, 0);
  assert.match(t.c.send('да'), /№ 1 передан/);
});
