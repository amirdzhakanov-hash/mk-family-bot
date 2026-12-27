// Числа словами и разговорный казахский: с особыми буквами и без них.
import test from 'node:test';
import assert from 'node:assert/strict';
import { at, chat } from './helper.js';
import { byId } from '../src/db.js';
import { parse } from '../src/parse.js';
import { cheapest, suggest } from '../src/pick.js';
import { clock } from '../src/time.js';

const now = at('15:00');
const plain = (s) => s.replace(/[әғқңөұүі]/g, (c) => ({ ә: 'а', ғ: 'г', қ: 'к', ң: 'н', ө: 'о', ұ: 'у', ү: 'у', і: 'и' })[c]);

// Число -> слова. Написано отдельно от src/numbers.js, чтобы проверка была честной.
const words = (...x) => x.filter(Boolean).join(' ');
const K1 = ['', 'бір', 'екі', 'үш', 'төрт', 'бес', 'алты', 'жеті', 'сегіз', 'тоғыз'], K10 = ['', 'он', 'жиырма', 'отыз', 'қырық', 'елу', 'алпыс', 'жетпіс', 'сексен', 'тоқсан'];
const kk = (n) => (n >= 1000 ? words(kk(Math.floor(n / 1000)), 'мың', kk(n % 1000)) : words(n >= 200 && K1[Math.floor(n / 100)], n >= 100 && 'жүз', K10[Math.floor(n % 100 / 10)], K1[n % 10]));
const R1 = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const R10 = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'], R100 = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];
const ru = (n) => (n >= 1000 ? words(ru(Math.floor(n / 1000)).replace(/один$/, 'одна').replace(/два$/, 'две'), 'тысяч', ru(n % 1000)) : words(R100[Math.floor(n / 100)], n % 100 < 20 ? R1[n % 100] : words(R10[Math.floor(n % 100 / 10)], R1[n % 10])));

test('«жиырма мын алты адам»: бот называет понятые числа', () => {
  for (const m of ['жиырма мын алты адам', 'жиырма мың, алты адамға', 'алты адам жиырма мың теңгеге', '20мын 6адам']) {
    const c = chat(), r = c.send(m);
    assert.deepEqual([c.s.want.people, c.s.want.budget], [6, 20000], m);
    assert.match(r, /6 адамға, бюджет 20 000 ₸/);
  }
  assert.match(chat().send('двадцать тысяч, шесть человек'), /на 6 человек, бюджет 20 000 ₸/);
});

test('все числа прописью: деньги и гости рядом не склеиваются', () => {
  const ok = (m, people, budget) => { const p = parse(m, now); assert.deepEqual([p.people, p.budget, p.dishes.length], [people, budget, 0], m); };
  for (let n = 1; n <= 200; n++) { ok(`${kk(n)} адамға`, n); ok(plain(`${kk(n)} адамға`), n); if (n > 1) ok(`нас ${ru(n)} человек`, n); }
  for (let b = 1000; b <= 150000; b += 1000) for (const n of [2, 4, 6, 10, 14, 24]) {
    ok(`${kk(b)} ${kk(n)} адам`, n, b); ok(plain(`${kk(n)} адамға ${kk(b)}ға дейін`), n, b);
    ok(`${ru(b)} ${ru(n)} человек`, n, b); ok(`на ${ru(n)} человек до ${ru(b)}`, n, b);
  }
  for (let b = 1100; b <= 20000; b += 100) { ok(`${kk(b)} теңге`, undefined, b); ok(`бюджет ${ru(b)} тенге`, undefined, b); }
});

test('слова с двойным смыслом и числа в названиях', () => {
  const p = (m, pending, lang) => parse(m, now, pending, lang), qty = (m) => p(m).dishes.map((d) => d.qty);
  assert.equal(p('он торт хочет').people, undefined); assert.equal(p('он торт хочет').dishes[0].label, 'торт');
  assert.equal(p('торт', 'people', 'kk').people, 4); assert.equal(p('торт', 'people', 'ru').people, undefined);
  assert.equal(p('он', 'people', 'kk').people, 10); assert.equal(p('шесть, не острое', 'collect').people, 6);
  assert.deepEqual(qty('екі палау және үш айран'), [2, 3]); assert.deepEqual(qty('2х донер, кола x3'), [2, 3]); assert.deepEqual(qty('2 донера и 3 колы'), [2, 3]);
  assert.deepEqual(qty('пиде два сыра'), [null]); assert.deepEqual(qty('кола полтора литра'), [null]); assert.equal(p('кола 500 мл').budget, undefined);
  assert.equal(p('бешбармак на 4х').people, 4); assert.equal(p('екi адамга бiрдеңе').people, 2, 'латинская i');
  const c = chat(); c.send('комбо номер два'); assert.match(byId.get(c.s.cart.items[0].id).name, /№2/);
  for (const [m, budget] of [['до 7,5 тыс на двоих', 7500], ['20.000 тг', 20000], ['бір жарым мың теңге', 1500], ['до пяти с половиной тысяч', 5500], ['тысяч двадцать', 20000], ['плов 12000 тг завтра в 12', 12000], ['на 2 за 15000', 15000]]) assert.equal(p(m).budget, budget, m);
});

test('время словами', () => {
  for (const [m, hm, pending] of [['к семи вечера', '19:00'], ['кешкі жетіде', '19:00'], ['жетіге жеткізіңіз', '19:00'], ['жетіге', '19:00', 'time'], ['сағат жеті жарымда', '19:30'], ['к полвосьмого', '19:30'], ['в семь тридцать', '19:30'],
    ['девятнадцать ноль ноль', '19:00', 'time'], ['к 19-30', '19:30'], ['түскі екіде', '14:00'], ['через полтора часа', '16:30'], ['екі сағаттан кейін', '17:00'], ['нас 2 к 19:00', '19:00']]) assert.equal(clock(parse(m, now, pending).time.at), hm, m);
  const p = parse('кешке алты адамға тамақ керек', now); assert.deepEqual([p.people, p.time.at], [6, undefined]); // «кешке алты адамға» — вечером на шестерых, а не к шести
});

test('казахский диалог без особых букв до заказа', () => {
  const c = chat();
  for (const m of ['Салеметсиз бе', 'казак', 'алты адам, жиырма мын, ащы болмасын', 'расимде', 'акелип бериниз, кала ишинде', 'косыныз', 'Маметова жиырма бес, патер уш', 'кешки сегизге', 'каспимен'])
    assert.match(c.send(m), /[әғқңөұүі]/, `на «${m}» отвечаем по-казахски`);
  assert.equal(c.orders.length, 0); c.send('арине');
  const o = c.orders[0];
  assert.deepEqual([o.people, o.address, o.time, o.pay, o.mode, o.zone], [6, 'Маметова жиырма бес, патер уш', '20:00', 'Kaspi', 'delivery', 'city']);
  assert.ok(o.notes.includes('без острого')); assert.ok(o.items.length > 1);
});

test('согласие, отказ и филиал по-казахски', () => {
  for (const m of ['әрине', 'жақсы', 'рәсімдейміз', 'жарайды']) assert.equal(parse(m, now).yes, true, m);
  for (const m of ['жоқ', 'қажет емес', 'рәсімдемеңіз', 'келіспеймін']) assert.ok(parse(m, now).no && !parse(m, now).yes, m);
  const c = chat(); for (const m of ['екі капучино', 'иә', 'өзім аламын', 'екінші']) c.send(m);
  assert.equal(c.s.order.branch, 1);
});

test('в бюджете всегда есть ответ, «другой вариант» не повторяется', () => {
  for (const cuisine of ['kazakh', 'uzbek', 'turkish', 'asian', 'european', 'fastfood']) for (const people of [1, 2, 6, 12]) for (const each of [1500, 2500, 3500, 5000]) {
    const w = { cuisine, people, budget: each * people };
    assert.ok(suggest(w, now).sets.length || cheapest(w, now).total > w.budget, JSON.stringify(w));
    const c = chat(), key = () => JSON.stringify(c.s.cart), seen = new Set(); c.s.want = w; c.send('другой вариант'); seen.add(key());
    for (let i = 0; i < 4; i++) if (!/Других наборов/.test(c.send('другой вариант'))) { assert.ok(!seen.has(key()), JSON.stringify(w)); seen.add(key()); }
  }
});
