// Выбор ресторана и блюд. Считает только код и только по базе.
import { menu, restaurants } from './db.js';
import { EXCLUDE, stemHit } from './parse.js';
import { canServe, servesNow, earliest } from './time.js';

// Кухня -> рестораны по порядку пригодности и категории/названия, которые к ней относятся.
const CUISINES = {
  asian: [['Wok Point', /^(?!Пицца|Ролл\/Бургер|Кебабы)/], ['Afsona Family', /^Японская|том ям|рамен/i], ['Friday', /^Роллы/], ['NAN Cakes&Bakes', /^Азия/]],
  kazakh: [['Sarqyt', /^(?!Турецкая)/], ['Afsona Family', /бешбармак|куырдак|кеспе/i], ['AFSONA', /бешбармак|куырдак|кеспе/i]],
  uzbek: [['AFSONA', /^(?!Пицца)/], ['Afsona Family', /^(Тесто|Мангал)|плов|лагман|узбек|ташкент/i]],
  turkish: [['Taksim Fast Food', /^(Донер|Дурум|Комбо|Супы|Салат|Гарнир)|пиде/i], ['Sarqyt', /^Турецкая/], ['NAN Cakes&Bakes', /кофте|кефте|люля|дурум/i]],
  european: [['NAN Cakes&Bakes', /^(Паста|Основные|Пиццеты|Бургеры|Салаты|Супы)/], ["Traveler's Coffee", /./], ['Afsona Family', /спагетти|фетучини|телятина|шницель/i]],
  fastfood: [['Taksim Fast Food', /./], ['Friday', /./], ['Wok Point', /бургер|ролл\/|пицца|фри/i]],
};
const KINDS = {
  breakfast: ['NAN Cakes&Bakes', "Traveler's Coffee", 'Afsona Family'], dessert: ["Traveler's Coffee", 'NAN Cakes&Bakes', 'AFSONA'],
  coffee: ["Traveler's Coffee"], kids: ['Afsona Family', 'NAN Cakes&Bakes', 'AFSONA'],
};
const SIDES = new Set(['side', 'salad', 'snack', 'bread', 'soup', 'bakery']);
const GENERIC = ['Taksim Fast Food', 'AFSONA', 'Wok Point', 'NAN Cakes&Bakes', 'Afsona Family', 'Friday', "Traveler's Coffee", 'Sarqyt'];

export const sum = (items) => items.reduce((s, i) => s + i.x.price * i.qty, 0);

/** Подходит ли блюдо под ограничения гостя. Нет описания — значит, проверить нельзя, не берём. */
export function allowed(x, want) {
  if (want.spicy === false && x.spicy) return false;
  if (want.exclude?.length && x.noInfo && x.role !== 'drink') return false;
  return !(want.exclude || []).some((k) => EXCLUDE[k].hit.test(x.text));
}
const ofCuisine = (x, want) => {
  const f = want.cuisine && CUISINES[want.cuisine].find(([r]) => r === x.rest)?.[1];
  return !f || f.test(x.category) || (!f.source.startsWith('^(?!') && f.test(x.name));
};
const pool = (rest, want) => menu.filter((x) => x.rest === rest && allowed(x, want) && !x.mismatch && (SIDES.has(x.role) || ofCuisine(x, want)));

function mainsFor(rest, want) {
  const all = pool(rest, want);
  if (want.kind === 'breakfast') return all.filter((x) => x.role === 'breakfast' && x.serves !== 2);
  if (want.kind === 'dessert') return all.filter((x) => x.role === 'dessert');
  if (want.kind === 'coffee') return all.filter((x) => x.category === 'Горячие напитки');
  let mains = all.filter((x) => x.role === 'main');
  // На второе не хватает бюджета: берём и сытные супы этой кухни (кеспе, сорпа)
  if (want.budget && mains.length && mains.every((x) => x.price > want.budget / (want.people || 1))) mains = all.filter((x) => x.role === 'main' || (x.role === 'soup' && ofCuisine(x, want)));
  const hot = want.spicy === true ? mains.filter((x) => x.spicy) : [];
  return hot.length ? hot : mains;
}

/** Набор на want.people гостей: каждому своё блюдо, затем общие закуски, пока позволяет бюджет. */
export function buildSet(rest, want, variant = 0) {
  const n = want.people || 1, B = want.budget ?? Infinity;
  const all = pool(rest, want), mains = mainsFor(rest, want);
  if (!mains.length) return null;
  const drink = Math.min(...all.filter((x) => x.role === 'drink').map((x) => x.price), 1000);

  // Готовый набор ресторана на столько же человек — второй вариант
  if (variant === 1 && !want.kind) {
    const ready = all.filter((x) => (x.role === 'combo' || x.role === 'group') && x.serves && n % x.serves === 0 && (x.serves > 1 || n === 1) && x.price * (n / x.serves) <= B)
      .sort((a, b) => b.serves - a.serves || b.price - a.price)[0];
    if (ready) return done(rest, [{ x: ready, qty: n / ready.serves }], B);
  }

  const kid = want.kids && n > 1 && !want.kind ? all.filter((x) => x.role === 'kids' && x.price <= B / n).sort((a, b) => a.price - b.price)[0] : null;
  const adults = n - (kid ? 1 : 0);
  const prices = mains.map((x) => x.price).sort((a, b) => a - b);
  const target = B === Infinity ? prices[Math.floor(prices.length / 2)] : Math.min((B / n) * 0.8, prices[Math.floor(prices.length * 0.8)]);
  const sorted = [...mains].sort((a, b) => Math.abs(a.price - target) - Math.abs(b.price - target) || a.id.localeCompare(b.id));
  const kinds = Math.min(adults, n >= 8 ? 4 : 3);
  const chosen = [], heads = new Set();
  let skip = variant * kinds;
  for (const x of sorted) {
    const key = x.nameStems.filter((s) => s.length >= 4);
    if (key.some((s) => heads.has(s))) continue; // не два рамена и не трое мантов подряд
    key.forEach((s) => heads.add(s));
    if (skip-- > 0) continue;
    chosen.push(x); if (chosen.length === kinds) break;
  }
  if (!chosen.length) return variant ? buildSet(rest, want, 0) : null;
  const items = chosen.map((x, i) => ({ x, qty: Math.floor(adults / chosen.length) + (i < adults % chosen.length ? 1 : 0) }));
  if (kid) items.push({ x: kid, qty: 1 });

  // Не влезли в бюджет: меняем самое дорогое на более дешёвое
  const cheap = [...mains].sort((a, b) => a.price - b.price);
  while (sum(items) > B) {
    const big = items.filter((i) => i.x.price > cheap[0].price && i.x !== kid).sort((a, b) => b.x.price - a.x.price)[0];
    if (!big) return null;
    const next = cheap.filter((x) => x.price < big.x.price && !items.some((i) => i.x === x)).at(-1) ?? cheap[0];
    const same = items.find((i) => i !== big && i.x === next);
    if (same) { same.qty += big.qty; items.splice(items.indexOf(big), 1); } else big.x = next;
  }

  // Общие закуски: оставляем место под напиток
  if (!want.kind && (B !== Infinity || n >= 3)) {
    const room = () => (B === Infinity ? Infinity : B - drink) - sum(items);
    const max = B === Infinity ? 1 : Math.max(1, Math.ceil(n / 2));
    const byRole = ['salad', 'side', 'snack', 'bakery', 'bread'];
    for (let i = 0, tries = 0; i < max && tries < byRole.length * 3; tries++) {
      const role = byRole[tries % byRole.length];
      const s = all.filter((x) => x.role === role && x.price <= Math.min(room(), target * 1.2) && !items.some((it) => it.x === x)).sort((a, b) => b.price - a.price)[0];
      if (s) { items.push({ x: s, qty: 1 }); i++; }
    }
  }
  return done(rest, items, B);
}
const done = (rest, items, B) => ({ rest, items: items.map((i) => ({ id: i.x.id, qty: i.qty })), total: sum(items), fits: sum(items) <= B });

/** Самый дешёвый способ накормить n человек, когда бюджет нереальный. */
export function cheapest(want, now) {
  let best = null;
  const all = rank(want), open = all.filter((r) => servesNow(r, want.mode, now));
  for (const r of open.length ? open : all) {
    const x = mainsFor(r, want).sort((a, b) => a.price - b.price)[0];
    if (x && (!best || x.price < best.price)) best = x;
  }
  return best && done(best.rest, [{ x: best, qty: want.people || 1 }], Infinity);
}

/** Рестораны, подходящие гостю, лучшие первыми. */
export function rank(want) {
  if (want.rest) return [want.rest];
  if (want.cuisine) return CUISINES[want.cuisine].map(([r]) => r);
  if (want.kind && KINDS[want.kind]) return KINDS[want.kind];
  if (want.kids || want.family) return [...KINDS.kids, ...GENERIC.filter((r) => !KINDS.kids.includes(r))];
  if ((want.people || 1) >= 6) return ['AFSONA', 'Sarqyt', ...GENERIC.filter((r) => r !== 'AFSONA' && r !== 'Sarqyt')];
  return GENERIC;
}

/** До двух вариантов из ресторанов, которые успеют к нужному времени. */
export function suggest(want, now, variant = 0, limit = 2) {
  const at = want.at;
  const ready = (r) => (at ? canServe(r, want.mode, at, now) : servesNow(r, want.mode, now));
  const all = rank(want), open = all.filter(ready);
  // Без пожеланий по кухне первым предлагаем тот ресторан, что откроется раньше
  const byTime = (l) => (want.rest || want.cuisine ? l : [...l].sort((a, b) => earliest(a, want.mode, now, at) - earliest(b, want.mode, now, at)));
  const out = [];
  for (const r of open) { const s = buildSet(r, want, variant); if (s) out.push(s); if (out.length === limit) break; }
  return { sets: out, closed: byTime(all.filter((r) => !ready(r))), next: (r) => earliest(r, want.mode, now, at) };
}

// Где искать блюдо в первую очередь, если гость не назвал ресторан
const HOME = [[/^(бешбармак|куырдак|сорпа|казы|баурсак)/, 'kazakh'], [/^(плов|лагман|мант|самс|шурп|чучвар)/, 'uzbek'], [/^(донер|дурум|пиде)/, 'turkish'], [/^(ролл|рамен|воккер|сомян|фунчоз|филадельф|удон)/, 'asian'], [/бургер|^пицц/, 'fastfood']];

/** Поиск блюда. full — совпали все слова гостя; near — нашлось только главное слово. */
export function findDish(line, want, rest) {
  const items = menu.filter((x) => !rest || x.rest === rest);
  const inName = (q, x) => x.nameStems.some((s) => stemHit(q, s)) || x.alias.includes(q);
  const inText = (q, x) => inName(q, x) || (!/^\d/.test(q) && x.textStems.some((s) => stemHit(q, s)));
  const words = [...line.stems, ...line.unknown];
  const hits = (x) => line.stems.filter((q) => inName(q, x)).length;
  const exact = (x) => line.stems.filter((q) => x.nameStems.includes(q)).length + (x.nameStems[0] === line.stems[0] || x.alias.includes(line.stems[0]) ? 1 : 0);
  const place = (x) => { const i = order.indexOf(x.rest); return i < 0 ? 99 : i; };
  const head = line.head ?? (line.unknown.length ? null : line.stems[0]), n = want.people || 1;
  const home = HOME.find(([r]) => line.stems.some((q) => r.test(q)))?.[1];
  const order = home && !want.cuisine ? [...new Set([...rank({ cuisine: home }), ...GENERIC])] : rank(want);
  // Наборы и блюда на компанию — только если их просили или они ровно на столько гостей
  const set = (x) => (x.role === 'combo' || x.role === 'group') && !line.stems.includes('комб') && x.serves !== n ? 1 : 0;
  const fit = (x) => (line.stems.includes('комб') && x.serves === n ? 0 : 1);
  const sort = (a, b) => set(a) - set(b) || fit(a) - fit(b) || hits(b) - hits(a) || (a.role === 'kids') - (b.role === 'kids') || (home ? place(a) - place(b) || exact(b) - exact(a) : exact(b) - exact(a) || place(a) - place(b)) || a.mismatch - b.mismatch || a.price - b.price;
  const full = head ? items.filter((x) => inName(head, x) && words.every((q) => inText(q, x))).sort(sort) : [];
  if (full.length) return { full, near: [] };
  return { full: [], near: head ? items.filter((x) => inName(head, x)).sort((a, b) => a.price - b.price) : [] };
}

// Что предложить к заказу
const PAIR = [
  [/плов|манты|лагман|шашлык|люля|бешбармак|куырдак|самса|чучвар|сорпа|кеспе|узбек/, [/чай/, /компот/, /айран/, /морс/]],
  [/донер|дурум|пиде|чопшиш|адана|кофте|кебаб/, [/айран/, /кока|coca/, /морс/]],
  [/бургер|пицц|наггетс|шницель|фри|сэндвич/, [/кока|coca/, /фьюз/, /лимонад/, /морс/]],
  [/рамен|воккер|сомян|том-?ям|ролл|рис |фунчоз|филадельф/, [/фьюз|айс/, /сок/, /лимонад/]],
  [/завтрак|омлет|сырник|круассан|торт|чизкейк|блины|каша|менемен/, [/капучино s|капучино/, /чай/, /сок/, /лимонад/]],
  [/латте|капучино|американо|раф/, [/круассан/, /торт/]],
];
/** Одна допродажа из того же ресторана. */
export function upsell(cart, want, order, freeFrom) {
  const have = cart.items.map((i) => ({ x: menu.find((m) => m.id === i.id), qty: i.qty }));
  const total = sum(have), left = (want.budget ?? Infinity) - total, n = want.people || 1;
  const safe = { ...want, spicy: want.spicy ?? false };
  const pool = menu.filter((x) => x.rest === cart.rest && allowed(x, safe) && !have.some((h) => h.x.id === x.id));
  const gap = order.mode === 'delivery' ? freeFrom - total : 0;
  const roles = ['drink', 'dessert', 'salad', 'side', 'snack'].filter((r) => r === 'drink' ? !have.some((h) => h.x.role === 'drink') : true);
  const text = have.map((h) => h.x.name.toLowerCase()).join(' ') + ' ';
  const prefs = PAIR.find(([r]) => r.test(text))?.[1] ?? [];
  const pref = (x) => { const i = prefs.findIndex((r) => r.test(x.name.toLowerCase())); return i < 0 ? 9 : i; };

  // До бесплатной доставки осталось немного: берём позицию, которая закрывает разницу
  if (gap > 0 && gap <= 3000) {
    const c = pool.filter((x) => roles.includes(x.role) && x.price >= gap && x.price <= gap + 1500 && x.price <= left + Math.max(0, (want.budget ?? 0) * 0.05))
      .sort((a, b) => pref(a) - pref(b) || a.price - b.price)[0];
    if (c) return { id: c.id, qty: 1, frees: true, over: Math.max(0, c.price - left) };
  }
  for (const role of roles) {
    const c = pool.filter((x) => x.role === role).sort((a, b) => pref(a) - pref(b) || a.price - b.price);
    const x = c.find((y) => y.price <= left && (role !== 'drink' || pref(y) < 9)) ?? c.find((y) => y.price <= left);
    if (x) return { id: x.id, qty: role === 'drink' && n === 2 && x.price * 2 <= left && !/литр|1 ?л|800/i.test(x.portion) ? 2 : 1, over: 0 };
  }
  const any = pool.filter((x) => x.role !== 'sauce').sort((a, b) => a.price - b.price)[0];
  return any ? { id: any.id, qty: 1, over: Math.max(0, any.price - left) } : null;
}
