// Выбор ресторана и блюд. Считает только код и только по базе.
import { byId, menu, delivery } from './db.js';
import { norm } from './text.js';
import { EXCLUDE, INGREDIENT, stemHit } from './parse.js';
import { earliest, takes } from './time.js';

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

const SWEETS = /сахар|сироп|варень|джем|сгущ|(?<![а-я])мед(?:ом|ов[а-я]+|а|е|у)?(?![а-я])|карамел|шоколад|нутелл|топпинг|сладк|сладост|ягод|банан|манго|яблок|маракуй|(?<![а-я])бал(?![а-я])/, SODA = /кола|cola|фанта|спрайт|пепси|тоник|булл|(?<![а-я])сок(?![а-я])|морс|компот|лимонад|фьюз|айс.?ти|милкшейк|коктейл|смузи|какао|раф(?![а-я])|мохито/;
/** По названию и описанию блюдо сладкое: «чай не сладкий», «завтрак, только не сладкий». */
const sweet = (x) => x.role === 'dessert' || /сладк/.test(norm(x.category)) || (x.role === 'drink' && (SODA.test(norm(x.name)) || SWEETS.test(x.facts))) || (/breakfast|bakery/.test(x.role) && SWEETS.test(x.facts));
const hotDrink = (x) => /(?<![а-я])(?:чай|латте|капучино|американо|раф|какао|кофе|горяч)/.test(x.facts) && !/(?<![а-я])ice|айс|холодн|лед(?![а-я])|льд|тоник|лимонад|смузи|фьюз|газиров/.test(x.facts);
/** Подходит ли блюдо под ограничения гостя. Нет описания — значит, проверить нельзя, не берём. */
export function allowed(x, want) {
  if ((want.spicy === false && x.spicy) || (want.unsweet && sweet(x)) || (want.warm && x.role === 'drink' && hotDrink(x) !== (want.warm === 'hot'))) return false;
  if (want.exclude?.length && x.noInfo && x.role !== 'drink') return false;
  return !(want.exclude || []).some((k) => EXCLUDE[k].hit.test(x.facts));
}
/** «Двое не едят мясо»: пожелания с ограничением этих гостей. */
export const limited = (want, key) => (key === 'spicy' ? { ...want, spicy: false } : { ...want, exclude: [...(want.exclude || []), key] });
/** Пожелания с ограничениями всех сразу: такое блюдо подойдёт каждому за столом. */
const forAll = (want) => (want.some || []).reduce((w, { key }) => limited(w, key), want);
export const COMPANY = 5; // с этого числа гостей считаем вес и цену на человека
const rule = (x, cuisine) => CUISINES[cuisine]?.find(([r]) => r === x.rest)?.[1];
const fits = (x, f) => f.test(x.category) || (!f.source.startsWith('^(?!') && f.test(x.name));
const ofCuisine = (x, want) => { const f = rule(x, want.cuisine); return !f || fits(x, f); };
const house = (x) => { const c = Object.keys(CUISINES).find((k) => CUISINES[k][0][0] === x.rest); return !c || fits(x, rule(x, c)); }; // то, за чем идут в этот ресторан: в AFSONA плов, а не бургер
/** «Кроме донера», «не пью кофе», «не пью газировку»: от этого гость отказался. */
export const refused = (x, want) => (want.avoid || []).some((q) => x.nameStems.includes(q) || (x.role === 'drink' && ((/^кофе/.test(q) && /эспресс|кофе|латте/.test(x.facts)) || (/^газир/.test(q) && /(?<!не)газиров|кола|фанта|спрайт|тоник|лимонад|мохито|булл/.test(x.facts)))));
const unwanted = (x, want) => refused(x, want) || (want.not || []).some((c) => { const f = rule(x, c); return f && fits(x, f); });
const pool = (rest, want) => menu.filter((x) => x.rest === rest && allowed(x, want) && !x.mismatch && !unwanted(x, want) && (SIDES.has(x.role) || ofCuisine(x, want)));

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

/** Чем накормить гостей с ограничением: второе, а если в ресторане такого нет — суп, салат или гарнир. */
function mainsForSome(rest, want, key) {
  const w = limited(want, key), mains = mainsFor(rest, w);
  return (mains.length ? mains : pool(rest, w).filter((x) => /soup|salad|side/.test(x.role) && x.grams >= 200)).sort((a, b) => a.price - b.price);
}

/** Гость с ограничением за столом, где все заказали x: то же блюдо, если подходит, иначе близкое по цене и не дороже cap. */
export function insteadFor(x, want, key, cap = Infinity) {
  const { exclude, some, people, budget, avoid } = want, w = { exclude, some, people, budget, avoid };
  return allowed(x, limited(w, key)) ? x : mainsForSome(x.rest, w, key).sort((a, b) => (a.price > cap) - (b.price > cap) || Math.abs(a.price - x.price) - Math.abs(b.price - x.price))[0];
}

/** Набор на want.people гостей: каждому своё блюдо, затем общие закуски, пока позволяет бюджет. */
export function buildSet(rest, want, variant = 0, light = false) {
  const n = want.people || 1, B = want.budget ?? Infinity;
  const all = pool(rest, want), cheapFirst = (a, b) => a.price - b.price;
  let mains = mainsFor(rest, want).sort(cheapFirst);
  if (!mains.length) return null;
  // Компании советуем фирменное и сытное, а маленькие порции — если на сытные не хватает денег
  const hearty = n >= COMPANY && !want.kind && !light ? mains.filter((x) => house(x) && (x.grams ?? 250) >= 250) : [];
  if (hearty.length >= 4) mains = hearty;
  const drink = Math.min(...all.filter((x) => x.role === 'drink').map((x) => x.price), 1000);

  // Готовый набор ресторана на столько же человек — второй вариант
  if (variant === 1 && !want.kind && !want.some?.length) {
    const ready = all.filter((x) => (x.role === 'combo' || x.role === 'group') && x.serves && n % x.serves === 0 && (x.serves > 1 || n === 1) && x.price * (n / x.serves) <= B)
      .sort((a, b) => b.serves - a.serves || b.price - a.price)[0];
    if (ready) return done(rest, [{ x: ready, qty: n / ready.serves }], B);
  }

  const small = want.kids && (n > 1 || want.kids > 1) && !want.kind ? all.filter((x) => x.role === 'kids' && x.price <= B / n).sort(cheapFirst).slice(0, want.kids > 2 ? 2 : 1) : [];
  const kids = small.length ? Math.min(want.kids, n) : 0; // «с ребёнком» — одна детская порция
  const prices = mains.map((x) => x.price);
  const target = B === Infinity ? prices[Math.floor(prices.length / 2)] : Math.min((B / n) * 0.8, prices[Math.floor(prices.length * 0.8)]);
  const nearest = (list) => [...list].sort((a, b) => Math.abs(a.price - target) - Math.abs(b.price - target) || a.id.localeCompare(b.id));
  const kinds = Math.min(n - kids, n >= 8 ? 4 : 3);
  const chosen = [], heads = new Set();
  let skip = variant * kinds;
  for (const x of nearest(mains)) {
    const key = x.nameStems.filter((s) => s.length >= 4);
    if (key.some((s) => heads.has(s))) continue; // не два рамена и не трое мантов подряд
    key.forEach((s) => heads.add(s));
    if (skip-- > 0) continue;
    chosen.push(x); if (chosen.length === kinds) break;
  }
  if (!chosen.length && n > kids) return variant ? buildSet(rest, want, 0, light) : null;

  // Гостям с ограничением нужны свои порции, если выбранное им не подходит
  let others = n - kids;
  const own = [];
  for (const { n: k, key } of want.some || []) {
    const ok = (x) => allowed(x, limited(want, key));
    if (chosen.filter(ok).length * Math.floor(others / chosen.length) >= k) continue;
    const list = mainsForSome(rest, want, key);
    if (!list.length) return null;
    own.push(...split(nearest(list).slice(0, k >= 4 ? 2 : 1), k).map((i) => ({ ...i, list })));
    others -= k;
  }
  const items = split(chosen, Math.max(0, others)).map((i) => ({ ...i, list: mains }));
  const put = (i) => { const same = items.find((o) => o.x === i.x); if (!same) items.push(i); else { same.qty += i.qty; if (i.list.length < same.list.length) same.list = i.list; } };
  own.forEach(put);
  items.push(...split(small, kids));

  // Не влезли в бюджет: меняем самое дорогое на более дешёвое
  while (sum(items) > B) {
    const big = items.filter((i) => i.list && i.x.price > i.list[0].price).sort((a, b) => b.x.price - a.x.price)[0];
    if (!big) return mains === hearty ? buildSet(rest, want, variant, true) : null;
    items.splice(items.indexOf(big), 1);
    put({ ...big, x: big.list.filter((x) => x.price < big.x.price && !items.some((i) => i.x === x)).at(-1) ?? big.list[0] });
  }

  // Общие закуски: оставляем место под напиток
  if (!want.kind && (B !== Infinity || n >= 3)) {
    const room = () => (B === Infinity ? Infinity : B - drink * Math.ceil(n / 4)) - sum(items), everyone = forAll(want);
    const max = Math.ceil(n / (B === Infinity ? 4 : 2));
    const byRole = ['salad', 'side', 'snack', 'bakery', 'bread'];
    const shared = {};
    for (let i = 0, tries = 0; i < max && tries < byRole.length * max; tries++) {
      const role = byRole[tries % byRole.length], left = room();
      if (shared[role]) { if (shared[role].x.price <= left) { shared[role].qty++; i++; } continue; }
      const s = all.filter((x) => x.role === role && allowed(x, everyone) && x.price <= Math.min(left, target * 1.2) && !items.some((it) => it.x === x)).sort((a, b) => b.price - a.price)[0];
      if (s) { items.push(shared[role] = { x: s, qty: 1 }); i++; }
    }
  }
  return done(rest, items, B);
}
/** Делит k порций поровну между блюдами. */
const split = (list, k) => list.map((x, i) => ({ x, qty: Math.floor(k / list.length) + (i < k % list.length ? 1 : 0) })).filter((i) => i.qty);
const done = (rest, items, B) => ({ rest, items: items.map((i) => ({ id: i.x.id, qty: i.qty, })), total: sum(items), fits: sum(items) <= B });

/** Самый дешёвый способ накормить n человек, когда бюджет нереальный. */
export function cheapest(want, now) {
  let best = null;
  want = forAll(want);
  const all = rank(want), open = all.filter((r) => takes(r, want.mode, want, now));
  for (const r of open.length ? open : all) {
    const x = mainsFor(r, want).sort((a, b) => a.price - b.price)[0];
    if (x && (!best || x.price < best.price)) best = x;
  }
  return best && done(best.rest, [{ x: best, qty: want.people || 1 }], Infinity);
}

/** Рестораны, подходящие гостю, лучшие первыми. */
export function rank(want) {
  if (want.not?.length) return rank({ ...want, not: null }).filter((r) => !want.not.some((c) => CUISINES[c][0][0] === r)); // главный ресторан этой кухни
  if (want.skip?.length) return rank({ ...want, skip: null }).filter((r) => !want.skip.includes(r)); // «другой ресторан»
  if (want.rest) return [want.rest];
  if (want.cuisine) return CUISINES[want.cuisine].map(([r]) => r);
  if (want.kind && KINDS[want.kind]) return KINDS[want.kind];
  if (want.kids || want.family) return [...KINDS.kids, ...GENERIC.filter((r) => !KINDS.kids.includes(r))];
  if ((want.people || 1) >= 6) return ['AFSONA', 'Sarqyt', ...GENERIC.filter((r) => r !== 'AFSONA' && r !== 'Sarqyt')];
  return GENERIC;
}

/** До двух вариантов из ресторанов, которые успеют к нужному времени. */
export function suggest(want, now, variant = 0, limit = 2) {
  const at = want.at ?? want.from;
  const ready = (r) => takes(r, want.mode, want, now);
  const all = rank(want), open = all.filter(ready);
  // Без пожеланий по кухне первым предлагаем тот ресторан, что откроется раньше
  const byTime = (l) => (want.rest || want.cuisine ? l : [...l].sort((a, b) => earliest(a, want.mode, now, at) - earliest(b, want.mode, now, at)));
  // Двенадцать одинаковых пиде — не обед для компании: такие наборы в конец
  const dull = (s) => (want.people >= COMPANY && s.items.filter((i) => byId.get(i.id).role === 'main').length < 3 ? 1 : 0);
  const sets = open.map((r) => buildSet(r, want, variant)).filter(Boolean).sort((a, b) => dull(a) - dull(b)).slice(0, limit);
  return { sets, closed: byTime(all.filter((r) => !ready(r))), next: (r) => earliest(r, want.mode, now, at) };
}

// Где искать блюдо в первую очередь, если гость не назвал ресторан
const HOME = [[/^(бешбармак|куырдак|сорпа|казы|баурсак)/, 'kazakh'], [/^(плов|лагман|мант|самс|шурп|чучвар)/, 'uzbek'], [/^(донер|дурум|пиде)/, 'turkish'], [/^(ролл|рамен|воккер|сомян|фунчоз|филадельф|удон)/, 'asian'], [/бургер|^пицц/, 'fastfood']];

const MEAT = { кури: 'курица', чикен: 'курица', говяд: 'говядина', баран: 'баранина', конин: 'конина', рыб: 'рыба', балык: 'рыба' }, SECTION = { суп: 'soup', салат: 'salad' }; // «рыбный суп» — это и уха, и балык шурпа
const WATER = /вода|бонаква|туран|turan|^лепешка$/i, /* «и напиток», «и гарнир»: вода и лепёшка в конце */ SUSHI = /^Роллы|^Японская/; // «Чикен ролл» и «Ролл с цыплёнком» — не суши
/** Поиск блюда. full — совпали все слова гостя; near — нашлось только главное слово. */
// Известные блюда, которых в меню нет: что из меню к ним ближе всего. Слова здесь с начала: «омар», но не «комар»
const LIKE = [
  ['хинкал|дим ?сам|г[её]дз|вареник|пянсе|бууз|равиол', (x) => /^(?:мант|пельмен)/.test(x.key)],
  ['тирамис|морож|балмузд|эклер|пудинг|желе(?![а-я])|конфет|печень[ея]|кекс|маф+ин|брауни|макарони?(?!ы)|профитрол|пончик|донат|штрудел|панакот|пан+а кот|крем брюле|халв|зефир|безе(?![а-я])', (x) => x.role === 'dessert' && /торт|чизкейк|пирожн|рулет/.test(x.key)],
  ['греч(?:к|нев)|перловк|пшенк', (x) => /^(?:рис паров|булгур|картофельное пюре)/.test(x.key)],
  ['пирож(?:ок|к)|беляш|расстега|кулебяк', (x) => /^(?:самс|чебурек)/.test(x.key)],
  ['газировк|газированн', (x) => x.role === 'drink' && /^(?:кока|coca|спрайт|фанта)/.test(x.key)],
  ['саумал|боз[оаы](?![а-я])', (x) => /^(?:кымыз|кумыс|шубат)/.test(x.key)], ['кефир|ряженк', (x) => /^айран/.test(x.key)],
  ['биг ?мак|воппер|хот ?дог|твистер', (x) => /бургер/.test(x.key) && x.role === 'main'],
  ['фобо|пад ?тай|соба(?![а-я])|доширак|рамён', (x) => /рамен|удон|лапша/.test(x.key) && x.role === 'main'],
  ['харчо|солянк|рассольник|окрошк|щи(?![а-я])|уха(?![а-я])|минестрон|гаспачо|похлебк|свекольник', (x) => x.role === 'soup'],
  ['оливье|винегрет|селедк|сельд|мимоза|капрезе', (x) => x.role === 'salad'],
  ['ризотто|паэль|пенне|тальятел|макароны', (x) => /^(?:паста|лазанья|спагетти|фетучини)/.test(x.key)],
  ['гирос|фалафел|тако(?![а-я])|буррито|кесадиль', (x) => /^(?:донер|дурум)/.test(x.key)],
  ['рибай|тибон|томагавк|антрекот|отбивн|бифштекс|голубц|долма|барбекю', (x) => /^(?:шашлык|люля)/.test(x.key)],
  ['устриц|омар|лобстер|краб(?![а-я])|мид[ий]|осьминог|кальмар|икр[аыу](?![а-я])|форел|тунец|тунца', (x) => /семг|лосос|кревет|рыб|осетр|судак/.test(x.key) && /main|salad/.test(x.role)],
  ['какао|горячий шоколад', (x) => /^(?:латте|капучино|раф)/.test(x.key)],
  ['пепси|pepsi', (x) => /кока/.test(x.key)], ['миринд', (x) => /фанта/.test(x.key)], ['7 ?ап(?![а-я])|севен ?ап|швепс', (x) => /спрайт/.test(x.key)],
  ['квас|энергетик|тархун|нектар|боржоми|газировк|бабл', (x) => x.role === 'drink'],
].map(([r, hit]) => [new RegExp(`(?<![а-я])(?:${r})`), hit]);
export const foreign = (label) => LIKE.some(([r]) => r.test(norm(label ?? '')));
export function findDish(line, want, rest) {
  const sushi = /(?<![а-я])суш(?:и|к)/.test(norm(line.label ?? '')), items = menu.filter((x) => (!rest || x.rest === rest) && (!sushi || SUSHI.test(x.category)));
  if (line.role) return { full: items.filter((x) => x.role === line.role).sort((a, b) => WATER.test(a.name) - WATER.test(b.name) || a.price - b.price), near: [], named: [] }; // «и напиток»
  const inName = (q, x) => x.nameStems.some((s) => stemHit(q, s)) || x.alias.includes(q);
  const inText = (q, x) => inName(q, x) || (q === 'мяс' ? x.proteins.some((p) => !/рыб|море/.test(p)) : x.proteins.includes(MEAT[q])) || SECTION[q] === x.role || (!/^\d/.test(q) && x.textStems.some((s) => stemHit(q, s)));
  const words = [...line.stems, ...line.unknown];
  const hits = (x) => line.stems.filter((q) => inName(q, x)).length;
  const first = line.head ?? line.stems[0], exact = (x) => line.stems.filter((q) => x.nameStems.includes(q)).length + (x.nameStems[0] === first || x.alias.includes(first) ? 1 : 0);
  const said = (x) => (line.words ?? []).filter((q) => x.key.split(' ').includes(q)).length; // «американо» — не «Американ боул»
  const place = (x) => { const i = order.indexOf(x.rest); return i < 0 ? 99 : i; };
  const head = line.head ?? (line.unknown.length ? null : line.stems[0]), n = want.people || 1;
  const home = HOME.find(([r]) => line.stems.some((q) => r.test(q)))?.[1];
  const order = home && !want.cuisine ? [...new Set([...rank({ cuisine: home }), ...GENERIC])] : rank(want);
  // Наборы и блюда на компанию — только если их просили или они ровно на столько гостей
  const set = (x) => (x.role === 'combo' || x.role === 'group') && !line.stems.includes('комб') && x.serves !== n ? 1 : 0;
  const fit = (x) => (line.stems.includes('комб') && x.serves === n ? 0 : 1);
  const exact1 = (x) => x.key === line.name || !!line.same?.includes?.(x.id); // гость назвал блюдо целиком: «донер из говядины» — это не «Донер бокс из говядины»
  const sized = (x) => (line.size ? +(x.size === line.size || x.fit === line.size) : 0); // «пахлава 500 г», «большой капучино»
  const plate = (x) => (/^(кури|чикен|говяд|телят|баран|конин|мяс|рыб)/.test(head) && line.stems.length === 1 && x.role !== 'main' ? 1 : 0); // «курицу» — второе, а не бульон
  const sort = (a, b) => exact1(b) - exact1(a) || sized(b) - sized(a) || set(a) - set(b) || plate(a) - plate(b) || fit(a) - fit(b) || hits(b) - hits(a) || (a.role === 'kids') - (b.role === 'kids') || (home ? place(a) - place(b) || exact(b) - exact(a) : exact(b) - exact(a) || said(b) - said(a) || place(a) - place(b)) || a.mismatch - b.mismatch || a.price - b.price;
  const full = head ? items.filter((x) => exact1(x) || ((inName(head, x) || SECTION[head] === x.role) && words.every((q) => inText(q, x)))).sort(sort) : [];
  if (full.length && line.label === 'кофе') full.push(...items.filter((x) => /^американо/.test(x.key) && !full.includes(x))); // «кофе» без молочного — американо
  if (full.length) return { full, near: [], whole: exact1(full[0]), named: full.filter((x) => words.every((q) => inName(q, x))) };
  const kind = [head, ...line.stems].find((q) => q && !INGREDIENT.test(q) && items.some((x) => x.nameStems[0] === q)) ?? head; // «ананасты пицца», «жылқы донер»: похожее ищем среди пицц и донеров
  return { full: [], named: [], near: kind ? items.filter((x) => inName(kind, x)).sort((a, b) => (a.role === 'kids') - (b.role === 'kids') || (home ? place(a) - place(b) : 0) || (b.nameStems[0] === kind) - (a.nameStems[0] === kind) || a.mismatch - b.mismatch || a.price - b.price) : like(line.label, items) };
}
const like = (label, items) => { const [, hit] = LIKE.find(([r]) => r.test(norm(label ?? ''))) ?? []; return hit ? items.filter((x) => hit(x) && !x.mismatch).sort((a, b) => a.price - b.price) : []; };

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
  const total = sum(have), freeLeft = (want.budget ?? Infinity) - total, n = want.people || 1;
  const safe = { ...forAll(want), spicy: want.spicy ?? false };
  const pool = menu.filter((x) => x.rest === cart.rest && allowed(x, safe) && !refused(x, want) && !have.some((h) => h.x.id === x.id));
  const gap = order.mode === 'delivery' ? freeFrom - total : 0;
  const left = freeLeft - (want.budgetWithDelivery && gap > 0 ? delivery.courier_from_kzt : 0);
  const roles = ['drink', 'dessert', 'salad', 'side', 'snack'].filter((r) => r === 'drink' ? !have.some((h) => h.x.role === 'drink') : true);
  const text = have.map((h) => h.x.name.toLowerCase()).join(' ') + ' ';
  const prefs = PAIR.find(([r]) => r.test(text))?.[1] ?? [];
  const pref = (x) => { const i = prefs.findIndex((r) => r.test(x.name.toLowerCase())); return i < 0 ? 9 : i; };

  // До бесплатной доставки осталось немного: берём позицию, которая закрывает разницу
  if (gap > 0 && gap <= 3000) {
    const c = pool.filter((x) => roles.includes(x.role) && x.price >= gap && x.price <= gap + 1500 && x.price <= freeLeft + Math.max(0, (want.budget ?? 0) * 0.05))
      .sort((a, b) => pref(a) - pref(b) || a.price - b.price)[0];
    if (c) return { id: c.id, qty: 1, frees: true, over: Math.max(0, c.price - freeLeft) };
  }
  for (const role of roles) {
    const c = pool.filter((x) => x.role === role).sort((a, b) => pref(a) - pref(b) || a.price - b.price);
    const x = c.find((y) => y.price <= left && (role !== 'drink' || pref(y) < 9)) ?? c.find((y) => y.price <= left);
    if (x) return { id: x.id, qty: role === 'drink' ? Math.min(/литр|1 ?л|800/i.test(x.portion) ? Math.ceil(n / 4) : n, Math.max(1, Math.floor(left / x.price))) : 1, over: 0 }; // литр на четверых, маленький напиток каждому
  }
  return null; // нет уместного дополнения в бюджете — не навязываем случайный товар
}
