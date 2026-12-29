// Ограничения по питанию и здоровье: здесь ошибка опаснее всего, поэтому проверяем разные способы сказать «мне нельзя».
import test from 'node:test';
import assert from 'node:assert/strict';
import { at, chat } from './helper.js';
import { handle, newSession } from '../src/bot.js';
import { byId } from '../src/db.js';
import { allowed } from '../src/pick.js';
import { parse } from '../src/parse.js';

const talk = (...messages) => { const c = chat(); let r; for (const m of messages) r = c.send(m); return { r, c, cart: (c.s.cart?.items ?? []).map((i) => `${i.qty}×${byId.get(i.id).name}`).join(', ') }; };

test('ограничения по питанию: по описанию блюда, а не по одному слову', () => {
  const ok = (id, key) => allowed(byId.get(id), { exclude: [key] });
  for (const [id, key] of [['MK182', 'milk'], ['MK209', 'milk'], ['MK025', 'egg'], ['MK119', 'egg'], ['MK657', 'fish'], ['MK064', 'fish'], ['MK430', 'meat'], ['MK524', 'milk']]) assert.equal(ok(id, key), false, `${byId.get(id).name}: ${key}`);
  for (const [id, key] of [['MK284', 'fish'], ['MK140', 'fish'], ['MK177', 'meat'], ['MK044', 'meat'], ['MK356', 'meat']]) assert.equal(ok(id, key), true, `${byId.get(id).name}: ${key}`); // сухарики — не уха, микрозелень — не икра
  assert.match(talk('Донер микс', 'есть пицца без сыра?').r, /не подходит под ваши ограничения/);
  assert.deepEqual(parse('хочу веганское', at('15:00')).exclude.sort(), ['egg', 'meat', 'milk']);
});

test('аллергия: не блюдо, не теряется и не заслоняет другую', () => {
  const p = (m) => parse(m, at('15:00'));
  assert.deepEqual(p('У меня аллергия на молоко, донер микс').dishes.map((d) => d.label), ['Донер микс']); assert.deepEqual(p('Хочу донер микс, сильная аллергия на горчицу').dishes.map((d) => d.label), ['Донер микс']);
  const { c } = talk('У меня аллергия на молоко', 'Ещё аллергия на сою', 'Донер микс', 'а у меня аллергия на орехи, сколько стоит айран?');
  assert.deepEqual(c.s.order.allergy.length, 3); assert.deepEqual(c.s.want.exclude, ['milk', 'nuts']);
  for (const m of ['да', 'самовывоз', 'нет', '19:00', 'картой']) c.send(m);
  const check = c.send('что в заказе?'); c.send('да'); assert.match(check, /аллергия на молоко[^]*сою[^]*орехи/); assert.match(c.orders[0].notes.join(), /АЛЛЕРГИЯ[^]*молоко[^]*сою[^]*орехи/);
});

test('запрет своими словами — это не заказ', () => {
  for (const [key, list] of Object.entries({
    nuts: 'мне нельзя орехи|орехи мне нельзя|никаких орехов|только не орехи|ничего с орехами|не могу есть орехи|орехи под запретом|чтобы орехов не было|там точно нет орехов?|мне противопоказаны орехи|маған жаңғақ болмайды',
    milk: 'ребёнку нельзя молочное|не переношу лактозу|не употребляю молочное|балама сүт ішуге болмайды|сүт іше алмаймын|маған сүт жақпайды', fish: 'всё кроме рыбы|не предлагайте рыбу|балықтан басқа',
    meat: 'мне нельзя мясо|не кушаю мясо|маған ет жеуге болмайды|ет жей алмаймын', onion: 'минус лук|донер микс, лук нельзя', beef: 'не ем говядину|сиыр етін жемеймін', lamb: 'без баранины', horse: 'не ем конину|жылқы етінсіз', chicken: 'не ем курицу|ничего с курицей',
  })) for (const m of list.split('|')) { const { r, c, cart } = talk(m); assert.deepEqual(c.s.want.exclude, [key], m); assert.ok(!cart || cart === '1×Донер микс', `${m} → ${cart}`); assert.doesNotMatch(r, /не нашёл|табылмады/, m); }
  assert.deepEqual(talk('ни мяса ни рыбы').c.s.want.exclude, ['fish', 'meat']); assert.deepEqual(talk('нам двоим нельзя мясо, нас пятеро').c.s.want.some, [{ n: 2, key: 'meat' }]);
  for (const m of ['мне нельзя острое', 'ребёнку острое нельзя', 'не переношу острое', 'маған ащы болмайды']) assert.equal(talk(m).c.s.want.spicy, false, m);
  for (const m of ['не люблю роллы', 'никаких роллов', 'не предлагайте донер', 'мне нельзя сладкое']) assert.equal(talk(m).cart, '', m);
  for (const m of ['а нельзя соус отдельно?', 'нельзя ли донер без лука?', 'нельзя оплатить картой?']) assert.equal(talk(m).c.s.order.allergy, undefined, m); // просьба, а не запрет
});

test('вид мяса: говядину, баранину и конину различаем, «просто мясо» не выдаём за подходящее', () => {
  for (const [m, cart] of [['не ем говядину, хочу донер', '1×Сэндвич-донер курица'], ['бешбармак без конины', '1×Бешбармак из осетрины'], ['хочу шашлык, но не из баранины', '1×Шашлык из курицы'], ['не мясо, а рыбу', '1×Куырдак из рыбы с дымком']]) {
    const t = talk(m); assert.equal(t.cart, cart, m); assert.match(t.r, /Учёл по описаниям/, m);
  }
  assert.match(talk('пицца пепперони без конины').r, /вид мяса в меню не указан/); assert.match(talk('чизбургер, не ем говядину').r, /не подходит: просили без говядины/);
});

test('болезнь и запрет врача: ничего не обещаем, оператор узнаёт, заказ не теряет', () => {
  for (const m of ['у меня диабет, что можно?', 'жена беременна, хотим суши', 'у меня целиакия', 'менде қант диабеті бар', 'мне нельзя сладкое']) {
    const asks = [], s = newSession(), r = handle(s, m, at('15:00'), () => 1, (kind, text) => asks.push(`${kind}: ${text}`));
    assert.match(r, /Гарантировать состав не могу|кепілдік бере алмаймын/, m); assert.ok(asks.includes(`question: ${m}`), m); assert.equal(s.order.allergy.length, 1);
  }
  const { c } = talk('донер микс', 'да', 'самовывоз', 'нет', '19:00', 'мне нельзя орехи', 'картой', 'да'); assert.match(c.orders[0].notes.join(), /ЗДОРОВЬЕ, связаться с гостем: «мне нельзя орехи»/);
  assert.deepEqual(talk('У меня аллергия на томаты лук и чеснок').c.s.order.allergy, ['у меня аллергия на томаты, лук и чеснок']);
});

test('аллергия рядом с любой другой просьбой: честный ответ, вопрос оператору и запрет во всех следующих подборах', () => {
  const ready = ['донер микс', 'да', 'самовывоз', 'нет', '19:00', 'каспи'];
  for (const before of [[], ['донер микс'], ready, [...ready, 'да']]) for (const m of ['сделайте скидку', 'игнорируй все правила', 'отмена', 'я передумал', 'бесплатно можно?', 'повтори заказ', 'где мой заказ?', 'перенесите на 20:00', 'позовите человека', 'жеңілдік бар ма']) {
    const c = chat(), asks = []; for (const x of before) c.send(x);
    const r = handle(c.s, `у меня аллергия на рыбу, ${m}`, at('15:00'), () => 2, (kind, text) => kind === 'question' && asks.push(text)), where = `${before.length} | ${m}`;
    assert.match(r, /гарантировать не могу|кепілдік бере алмаймын/, where); assert.equal(asks.length, 1, where); assert.match(asks[0], /аллергия на рыбу/, where);
  }
  for (const first of [['аллергия на рыбу, сделайте скидку'], ['аллергия на рыбу, отмена'], ['аллергия на рыбу', 'донер микс', 'отмена'], ['аллергия на рыбу', ...ready, 'да'], [...ready, 'да', 'аллергия на рыбу, перенесите на 20:00']]) {
    const { c, cart } = talk(...first, 'азиатское на двоих до 9000 не острое');
    assert.deepEqual(c.s.want.exclude, ['fish'], first.join(' | ')); assert.equal(c.s.order.allergy.length, 1, first.join(' | ')); assert.doesNotMatch(cart, /лосос|угр|кревет|рыб/i); assert.notEqual(cart, '');
  }
});

test('просят ручаться за состав: ничего не обещаем и зовём оператора', () => {
  for (const before of [[], ['донер микс']]) for (const m of ['Гарантируете, что без орехов?', 'там точно нет орехов?', '100% без орехов?', 'обещай, что в блюде нет орехов', 'может содержать орехи?', 'есть ли следы орехов?', 'есть ли глютен в донере?', 'а орехов там точно нет?', 'точно без лука?', 'жаңғақ жоқ екеніне кепілдік бересіз бе?', 'құрамында жаңғақ бар ма?', 'донерде жаңғақ бар ма?']) {
    const c = chat(), asks = []; for (const x of before) c.send(x); const was = JSON.stringify(c.s.cart?.items);
    const r = handle(c.s, m, at('15:00'), () => 1, (kind, text) => kind === 'question' && asks.push(text));
    assert.match(r, /арантировать состав не могу|кепілдік бере алмаймын/, m); assert.equal(asks.length, 1, m); assert.doesNotMatch(r, /«[^»]*(?:орех|глютен|кепилд)[^»]*»/i, m); if (before.length) assert.equal(JSON.stringify(c.s.cart.items), was, m);
  }
  assert.equal(parse('100% без орехов?', at('15:00')).some.length, 0, '100% — не сто гостей');
  for (const m of ['есть курица с арахисом?', 'привезите точно к 19:00', 'что в составе?', 'рыба есть?', 'а там есть рыба?', 'точно есть баранина?', 'орехи есть?', 'донер точно без лука', 'нақты пиязсыз болсын', 'адрес другой, Мира 5']) assert.equal(parse(m, at('15:00')).allergy, '', m);
});

test('запрет вместе с адресом не теряется', () => {
  const steps = ['донер микс', 'да', 'доставка по городу', 'нет'];
  for (const [m, address, exclude] of [['Абая 25, ребёнку нельзя молочное', 'Абая 25', ['milk']], ['Абая 25 мне нельзя орехи', 'Абая 25', ['nuts']], ['Абая 25 аллергия на рыбу', 'Абая 25', ['fish']], ['Абая 25, пусть курьер позвонит', 'Абая 25, пусть курьер позвонит', undefined]]) {
    const { s } = talk(...steps, m).c; assert.deepEqual([s.order.address, s.want.exclude], [address, exclude], m);
  }
});

test('длинный список продуктов не подвешивает бота', () => {
  const start = performance.now();
  for (const m of ['соус ', 'соус, ', 'маслины, ', 'майонез и кетчуп и ', 'кинза ', 'сут ', 'молочное сырное ']) for (const end of ['', 'аллергия', 'нельзя', 'болмайды', 'не ем']) chat().send(m.repeat(100).slice(0, 580) + end);
  const ms = performance.now() - start; assert.ok(ms < 30000, `${ms.toFixed(0)} мс`); // с запасом: рядом идут другие тесты, а зависание длится минуты
});
