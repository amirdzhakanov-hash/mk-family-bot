// Шала-казахский: русские и казахские слова в одном сообщении, сокращения и казахский без ә ғ қ ң ө ұ ү і.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chat } from './helper.js';
import { byId, menu } from '../src/db.js';
import { mixed } from '../src/mixed.js';
import { norm } from '../src/text.js';
import { plainAddress } from '../src/parse.js';

const OFFER = ['донер микс и кола'], UPSELL = [...OFFER, 'самовывоз'], ADDRESS = [...OFFER, 'доставка по городу', 'нет'], TIME = [...ADDRESS, 'Тестовая 25'], PAY = [...TIME, '19:00'], CONFIRM = [...PAY, 'каспи'], AFTER = [...CONFIRM, 'да'];
const BOTH = '1×Донер микс, 1×Кока-Кола';
/** Прогоняет сообщения и возвращает последний ответ, корзину и заказ. */
const say = (before, message) => {
  const c = chat(); let r;
  for (const m of [...before, message]) r = c.send(m);
  return { r, c, o: c.s.order, w: c.s.want, step: c.s.pending, cart: (c.s.cart?.items ?? []).map((i) => `${i.qty}×${byId.get(i.id).name}`).join(', ') };
};

test('смешанная речь не портит названия из меню', () => {
  for (const x of menu) for (const text of [x.name, x.description]) assert.equal(mixed(norm(text)), norm(text).replace(/ +/g, ' ').trim(), x.name);
});

test('начало разговора: вопросы и заказы на смеси языков', () => {
  assert.match(say([], 'салем брат анау заказды отменить етип тасташ доставка долго болып кетти').r, /заказа в этом чате не вижу|тапсырыс көрінбейді/);
  assert.match(say([], 'доставкасы канша').r, /600/); assert.match(say([], 'картамен толесем бола ма').r, /Kaspi/); assert.match(say([], 'доставка долго?').r, /60 минут/);
  assert.doesNotMatch(say([], 'меню скиньте пж').r, /скид/i);
  assert.equal(say([], 'острый жок бирдене 2 адамга').w.spicy, false); assert.ok(say([], 'ешкандай мясо болмасын').w.exclude.includes('meat'));
  assert.match(say([], 'донер екеу кола биреу').cart, /^2×Донер[^,]*, 1×Кока-Кола$/);
  const { cart, o } = say([], 'екі донер бір кола доставкамен 19 00 ге Абая 10');
  assert.match(cart, /^2×Донер[^,]*, 1×Кока-Кола$/); assert.equal(o.address, 'Абая 10');
});

test('предложение: согласие, замены и вопросы на смеси языков', () => {
  for (const m of ['болат', 'бопты', 'мейли', 'ала беремин', 'осыны заказать етемиз', 'больше ничего не надо', 'басқа ештеңе керек емес', 'на этом всё', 'этого достаточно']) assert.equal(say(OFFER, m).step, 'mode', m);
  for (const [m, want] of [
    ['коланы екеу кыл', '1×Донер микс, 2×Кока-Кола'], ['донерди убрать етип кола калсын', '1×Кока-Кола'], ['кола емес фанта', '1×Донер микс, 1×Фанта'], ['фри да косып жибер', `${BOTH}, 1×Картофель фри`],
    ['убери всё, кроме колы', '1×Кока-Кола'], ['кола қалсын, басқасын алып таста', '1×Кока-Кола'], ['всё убери', ''], ['бәрін алып таста', ''], ['обе убери', ''],
    ...['помидор салманыз', 'лук коспай берш', 'соусты коп салып берш', 'соус отдельно', 'кола суык болсын', 'бул халал ма', 'острый ма', 'екеумизге жете ме', 'курамында лук бар ма', 'десерт не бар', 'жалпы сумма канша'].map((m) => [m, BOTH]),
  ]) assert.equal(say(OFFER, m).cart, want, m);
  assert.match(say(OFFER, 'донерди пиццага заменить етш').cart, /Пицца/); assert.match(say(OFFER, 'коланы айранга заменить етип берш').cart, /^1×Донер микс, 1×Айран$/);
});

test('гостей стало больше или меньше', () => {
  const SET = ['что-нибудь на троих не острое до 15000'];
  for (const [m, n] of [['ещё один человек будет', 4], ['тагы бир адам косылды', 4], ['еще двое придут', 5], ['один не придет', 2], ['на одного больше', 4], ['нас четверо', 4]]) assert.equal(say(SET, m).w.people, n, m);
  assert.equal(say(OFFER, 'ещё один человек будет').cart, BOTH);
});

test('доставка, адрес, время и оплата на смеси языков', () => {
  for (const [before, m, key, value] of [
    [OFFER, 'озим алып кетем', 'mode', 'pickup'], [OFFER, 'курьер болса жаксы', 'mode', 'delivery'], [OFFER, 'городтын ишинде', 'zone', 'city'], [OFFER, 'городтан тыс', 'zone', 'suburb'], [OFFER, 'нур ситиде турамыз', 'zone', 'suburb'],
    [PAY, 'налмен', 'pay', 'cash'], [PAY, 'каспиден аударам', 'pay', 'kaspi'], [PAY, 'картаммен болады', 'pay', 'card'],
    [CONFIRM, 'адрести Мира 17 ге поменять етш', 'address', 'Мира 17'], [CONFIRM, 'оплатаны наличкага ауыстыр', 'pay', 'cash'], [CONFIRM, 'самовывозга ауыстыр', 'mode', 'pickup'],
  ]) assert.equal(say(before, m).o[key], value, m);
  for (const m of ['доставка домой Абая 10', 'доставка үйге Абая 10', 'үйге жеткізіп беріңіз Абая 10', 'доставка в офис Абая 10', 'мен Абая 10 да тұрамын', 'курьермен Абая 10']) for (const before of [[...OFFER, 'да'], [...OFFER, 'доставка']]) assert.equal(say(before, m).o.address, 'Абая 10', m);
  for (const [m, clock] of [['7 лерге', '19:00'], ['8 вечерге', '20:00'], ['кешки сегизге', '20:00'], ['тездетип', '16:00'], ['22 00 ге дейин', '22:00']]) assert.match(say(TIME, m).r, new RegExp(clock), m);
  assert.match(say(CONFIRM, 'времяны 8 ге ауыстыр').r, /20:00/);
  for (const m of ['налом сдача с 10000', 'наличными, сдача 10 000', 'қолма-қол, сдача 10000 нан', 'налмен, 10 000 нан сдача', 'наличными, у меня 10000']) { const t = say(PAY, m); assert.deepEqual([t.o.pay, t.w.budget, t.o.address, t.cart], ['cash', undefined, 'Тестовая 25', BOTH], m); assert.match(t.o.notes.join(), /10 ?000/, m); }
  assert.equal(say(UPSELL, 'косып жибер онда').cart.split(', ').length, 3); assert.equal(say(UPSELL, 'жок тойдым').cart, BOTH); assert.equal(say(UPSELL, 'баска нарсе бар ма').cart, BOTH);
  for (const [said, address] of [['адресім мынау Абая 10', 'Абая 10'], ['мен Абая 10 да тұрамын', 'Абая 10'], ['біз Тургенева 80 деміз', 'Тургенева 80'], ['Абая 10-ға алып келші', 'Абая 10'], ['бизге Сазда 5 уйге', 'Сазда 5 уй'], ['Есет батыра 12 кв 5', 'Есет батыра 12 кв 5']]) assert.equal(plainAddress(said), address);
});

test('«доставка» и «самовывоз» не меняют язык ответа', () => {
  for (const m of ['доставка', 'самовывоз', 'картой']) assert.equal(say(['донер бар ма', 'иә'], m).c.s.lang, 'kk', m);
  assert.equal(say(OFFER, 'доставка').c.s.lang, 'ru'); assert.equal(say(['донер бар ма'], 'сколько стоит доставка?').c.s.lang, 'ru');
});

test('подтверждение и сообщения после заказа', () => {
  for (const m of ['отправить ете бер', 'иә бари дұрыс жибере бер', 'дуп дурыс']) assert.equal(say(CONFIRM, m).c.orders.length, 1, m);
  for (const m of ['тоқта адрести ауыстырам', 'дұрыс емес кола керек емес', 'больше ничего не надо', 'отправить етпе']) assert.equal(say(CONFIRM, m).c.orders.length, 0, m);
  for (const m of ['заказ келмеди', 'холодный келди', 'доставка кайда калды', 'кола келмеди', 'жарты сагат болды али жок']) { const t = say(AFTER, m); assert.match(t.r, /№ 1/, m); assert.equal(t.cart, '', m); }
  assert.match(say(AFTER, 'рахмет бари тамаша').r, /Пожалуйста|Оқасы жоқ/);
});
