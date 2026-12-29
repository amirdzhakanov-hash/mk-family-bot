// База меню: единственный источник блюд, цен и часов работы.
import { readFileSync } from 'node:fs';
import { norm, stem } from './text.js';
import { numerals } from './numbers.js';

const raw = JSON.parse(readFileSync(new URL('../data/menu.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
export const delivery = raw.delivery;

/** Вид текста, в котором сравниваем просьбу гостя и названия: «Том-ям» = «том ям». */
export const plain = (s, lang, pending) => norm(numerals(s, lang, pending)).replace(/(?<=[a-zа-я])-(?=[a-zа-я])/g, ' ');

const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
export const restaurants = raw.restaurants.map((r) => ({
  ...r,
  branches: r.branches.map((b) => {
    const open = hm(b.opens), close = hm(b.closes);
    return { ...b, open, close: close <= open ? close + 1440 : close }; // 01:00 и 02:00 — уже следующий день
  }),
}));

// Роль блюда нужна, чтобы собрать набор: основное, гарнир, напиток и т. д.
function roleOf({ category: c, name, price_kzt: price }) {
  const n = norm(name); c = norm(c);
  if (/компан/.test(c) || /^сэт|на 2 персон/.test(n)) return 'group';
  if (/комбо/.test(c)) return /завтрак/.test(n) ? 'breakfast' : 'combo';
  if (/спешл/.test(c)) {
    if (/латте|лимонад|айс ти|^чай/.test(n)) return 'drink';
    if (/^салат/.test(n)) return 'salad';
    if (/круассан|завтрак|вафли|менемен/.test(n)) return 'breakfast';
    if (/стрипс|наггетс|палочки|якитори/.test(n)) return 'snack';
    return 'main';
  }
  if (/завтрак|брекфест/.test(c)) return 'breakfast';
  if (/детск/.test(c)) return 'kids';
  if (/суп/.test(c)) return /рамен|токпокки/.test(n) ? 'main' : 'soup';
  if (/салат/.test(c)) return /боул/.test(n) ? 'main' : 'salad';
  if (/соус/.test(c)) return 'sauce';
  if (/гарнир/.test(c)) return 'side';
  if (/десерт|пахлава|сладости|снеки/.test(c)) return 'dessert';
  if (/напитк|лимонад|чай/.test(c)) return 'drink';
  if (/хлеб/.test(c) && !/выпечка/.test(c)) return 'bread';
  if (/тесто/.test(c)) return /мант|гульханум/.test(n) ? 'main' : 'bakery';
  if (/выпечка/.test(c)) return 'bakery';
  if (/закуски/.test(c)) return /бургер|сэндвич|ролл|кесадил|чипс/.test(n) ? 'main' : 'snack';
  if (/онигири/.test(n)) return 'snack';
  return price >= 14000 ? 'group' : 'main';
}

// На сколько человек рассчитана позиция. null — в базе не сказано.
function servesOf(x, role) {
  const n = norm(x.name);
  if (/на одного|1 персон/.test(n)) return 1;
  if (/двоих|на 2 персон|дуэт|свидание/.test(n)) return 2;
  if (/3-4х|на 4х|от 4 человек/.test(n)) return 4;
  const said = ` ${norm(x.description)}`.match(/ на (?:компанию )?(?:\d-)?(\d) (?:чел|персон)| ассорти на (двоих)/) ?? norm(x.description).match(/на компанию \d-(\d) чел/); // «Рассчитан на 6-8 человек»
  if (said) return +(said[1] ?? 2);
  if (role === 'group' || /компани/.test(n)) return null;
  if (role === 'combo') return /×2/.test(x.composition) ? 2 : 1;
  if (role === 'drink' && x.volume_ml >= 700) return Math.floor(x.volume_ml / 250); // чайник и литр лимонада — не на одного
  return 1;
}

const PROTEINS = {
  курица: /кури|курам|куроч|чикен|цыпл|товук|тавук/, говядина: /говя|говяж|телят|биф/, баранина: /баран|ягн/,
  конина: /конин|казы|тай кабырга/, рыба: /рыб|лосос|семг|тунец|осетр|сазан|судак|балык/, морепродукты: /кревет|кальмар|краб/,
};
const proteinsIn = (t) => Object.keys(PROTEINS).filter((p) => PROTEINS[p].test(t));

const sizeOf = (portion) => { const m = String(portion ?? '').match(/^(\d+(?:[.,]\d+)?) ?(л?)/); return m ? parseFloat(m[1].replace(',', '.')) * (m[2] ? 1000 : 1) : null; }; // «1 литр» — 1000 мл
export const menu = raw.menu.map((x) => {
  const n = norm(x.name);
  const text = norm(`${x.name} ${x.description} ${x.composition}`);
  const role = roleOf(x);
  const inName = proteinsIn(n), inDesc = proteinsIn(norm(x.description));
  const caps = x.name === x.name.toUpperCase();
  return {
    id: x.id, rest: x.restaurant, category: x.category, price: x.price_kzt, portion: x.portion,
    name: caps ? x.name[0] + x.name.slice(1).toLowerCase() : x.name.trim(),
    key: plain(x.name), base: plain(x.name).replace(/ [sml]$/, ''), role, serves: servesOf(x, role), text, description: x.description,
    // Чего нет в названии, но гость так скажет: «Филадельфия» — это ролл, «Шашлык на двоих» — комбо
    alias: [/^(Роллы|Японская)/.test(x.category) && !/онигири/i.test(x.name) && 'ролл', x.category === 'Комбо' && 'комб', /супчик/i.test(x.name) && 'суп', /^Фьюз/i.test(x.name) && 'айс', (x.category === 'Воккер' || /wok/i.test(x.name)) && 'воккер', ...(role === 'bread' ? ['хлеб', 'нан'] : [])].filter(Boolean),
    nameStems: n.replace(/ к супу$/, '').split( // «Гренки к супу» — не суп
      /[^a-zа-я0-9]+/).filter(Boolean).map(stem),
    textStems: text.split(/[^a-zа-я0-9]+/).filter(Boolean).map(stem),
    proteins: inName.length ? inName : [...new Set([...inDesc, ...proteinsIn(norm(x.composition)), x.main_protein_auto].filter(Boolean))],
    composition: x.composition, grams: x.weight_g || null, size: x.weight_g || sizeOf(x.portion), spicy: x.spiciness === 'острое',
    servedSpicy: x.spiciness !== 'острое' && /острым перцем/.test(x.spiciness_note),
    noInfo: !x.description && !x.composition,
    // Название говорит одно мясо, описание другое: такое уточняет оператор.
    mismatch: inName.length > 0 && inDesc.length > 0 && !inName.some((p) => inDesc.includes(p)),
  };
});
const BESIDE = /(?:(?<![а-я])к|дополняет|оттеняют|спутник) (?:любому )?(?:мясн|мясу|шашлыка)[^.]*|без которого плов не плов/g; // «гарнир к мясным блюдам» — в самом гарнире мяса нет
// Набор состоит из блюд того же ресторана: ограничения проверяем и по их описаниям («плов» в комбо — это мясо)
for (const x of menu) {
  const inside = new Set(norm(x.composition).split(/[^a-zа-я0-9]+/).map(stem));
  x.facts = [x, ...menu.filter((y) => x.composition && y.rest === x.rest && !y.composition && y.nameStems.every((s) => inside.has(s)))].map((y) => y.text.replace(BESIDE, '')).join(' ');
}
// Одно блюдо в разных порциях: «Капучино S» и «Капучино L», пахлава 100 и 500 г
for (const x of menu) {
  const kin = menu.filter((y) => y.rest === x.rest && y.base === x.base).map((y) => y.size);
  if (Math.min(...kin) < Math.max(...kin)) x.fit = x.size === Math.max(...kin) ? 'big' : 'small';
}
export const byId = new Map(menu.map((x) => [x.id, x]));
export const restByName = new Map(restaurants.map((r) => [r.name, r]));
