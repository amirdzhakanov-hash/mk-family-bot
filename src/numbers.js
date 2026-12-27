// Числа словами -> цифрами, до остального разбора сообщения:
// «жиырма мың, алты адам» -> «20000 ₸, 6 адам», «до пяти с половиной тысяч» -> «до 5500 ₸», «на троих» -> «на 3 чел».
import { norm } from './text.js';

// Слова записаны после norm(): без ә, қ, ң, ө, ү и ё. Через | идут падежи и частые опечатки.
const KK = {
  1: 'бир', 2: 'еки|екы|эки', 3: 'уш', 4: 'торт', 5: 'бес', 6: 'алты|алти', 7: 'жети|жеты', 8: 'сегиз|сегыз', 9: 'тогыз|тогиз|тогуз',
  10: 'он', 20: 'ж[иый]+рма', 30: 'отыз|отиз', 40: 'кыры?к|кырик', 50: 'елу|элу', 60: 'алпыс|алпис', 70: 'жетпис|жетпыс', 80: 'сексен', 90: 'токсан',
  100: 'жуз', 1000: 'мынг?',
};
const RU = {
  1: 'один|одн[аоу]|одного|одной|одному', 2: 'два|две|двух|двум', 3: 'три|трех|трем', 4: 'четыре|четырех|четырем', 5: 'пят[ьи]', 6: 'шест[ьи]',
  7: 'сем[ьи]', 8: 'восемь|восьми', 9: 'девят[ьи]', 10: 'десят[ьи]', // «семью» — это «на семью», а не 7
  11: 'один?над?цат[ьи]', 12: 'двенад?цат[ьи]', 13: 'тринад?цат[ьи]', 14: 'четырнад?цат[ьи]', 15: 'пять?над?цат[ьи]', 16: 'шест?ь?над?цат[ьи]',
  17: 'семь?над?цат[ьи]', 18: 'восемь?над?цат[ьи]', 19: 'девять?над?цат[ьи]', 20: 'двад?цат[ьи]', 30: 'трид?цат[ьи]', 40: 'сорока?',
  50: 'пят[ьи]?десяти?', 60: 'шест[ьи]?десяти?', 70: 'сем[ьи]?десяти?', 80: 'вос[еь]м[ьи]?десяти?', 90: 'девяност[оа]',
  100: 'ст[оа]', 200: 'двести|двухсот', 300: 'триста|трехсот', 400: 'четыреста|четырехсот', 500: 'пят[ьи]?сот', 600: 'шест[ьи]?сот',
  700: 'сем[ьи]?сот', 800: 'вос[еь]м[ьи]?сот', 900: 'девят[ьи]?сот', 1000: 'тыс|тысяч[а-я]*|тыщ[а-я]*|косар[а-я]*',
};
// «Вдвоём», «на троих», «екеуміз»: сразу про людей
const GROUP = {
  2: 'двое|двоих|двоим|вдвоем|екеу', 3: 'трое|троих|троим|втроем|ушеу', 4: 'четверо|четверых|четверым|вчетвером|тортеу', 5: 'пятеро|пятерых|пятерым|впятером|бесеу',
  6: 'шестеро|шестерых|шестерым|вшестером|алтау', 7: 'семеро|семерых|семерым|всемером|жетеу', 8: 'восьмеро|восьмерых|ввосьмером', 9: 'девятеро|девятерых', 10: 'десятеро|десятерых|вдесятером',
};
const compile = (table, kind, end = '') => Object.entries(table).map(([v, words]) => ({ v: +v, kind, re: new RegExp(`^(?:${words})${end}$`) }));
const WORDS = [
  ...compile(KK, 'kk', '([гк][ае]|[дтн][ае]н?|[дт][ае]й|[дтн][ыи]н?|[дтл][ыи]к)?'), // жетіге, жетіде, мыңнан, мыңдай
  ...compile(RU, 'ru'), ...compile(GROUP, 'group', '(?:[ыи]?м[ыи]з[а-я]*|[гк][ае])?'),
];

const PEOPLE = /^(адам|киси|чел|персон|гост|конак)/;
const COUNTED = /^(адам|киси|чел|персон|гост|конак|порци|дана|минут|мин$|сагат|литр|тенге|тг$)/;
const CLOCK = /^(сагат|кешк[еи]|танг[иы]|танертен|туск[еи])$/;
const HOURS = ['перв', 'втор', 'трет', 'четв[её]рт', 'пят', 'шест', 'седьм', 'восьм', 'девят', 'десят', 'одиннадцат', 'двенадцат'];

function read(word) {
  const w = norm(word);
  if (/^\d+$/.test(w)) return { w, v: +w, kind: 'digits' };
  for (const { re, v, kind } of WORDS) { const m = w.match(re); if (m) return { w, v, kind, suffix: m[1], sure: /ө/i.test(word) }; }
  return { w };
}

/** Число до тысячи начиная со слова i: «жүз елу», «бес жүз», «двадцать пять». Возвращает [число, следующее слово]. */
function below1000(words, i) {
  const { kind, v } = words[i];
  if (kind === 'digits') return [v, i + 1];
  let sum = 0, room = 1000, n = i; // room: следующее слово должно быть меньше
  for (; words[n]?.kind === kind && (n === i || words[n].joined); n++) {
    const x = words[n];
    if (kind === 'kk' && x.v === 100 && n === i + 1 && sum < 10) { sum *= 100; room = 100; } // бес жүз = 5 × 100
    else if (x.v < room) { sum += x.v; room = x.v >= 100 ? 100 : x.v >= 20 || (x.v === 10 && kind === 'kk') ? 10 : 1; } else break;
    if (x.suffix) return [sum, n + 1]; // окончание бывает только у последнего слова числа
  }
  return [sum, n];
}

/** Число, которое начинается со слова i: { text, next } или null, если это не число. */
function numberAt(words, i, kazakh, pending) {
  const first = words[i], prev = words[i - 1]?.w ?? '';
  const at = (n) => (n === i || words[n]?.joined ? words[n] : undefined), is = (re, n) => re.test(at(n)?.w ?? '');
  if (first.kind === 'group') return { text: `${first.v} чел`, next: i + 1 };
  if (/^(тысяч|тыщ)$/.test(first.w) && at(i + 1)?.v < 1000) { const [v, next] = below1000(words, i + 1); return { text: `${v * 1000} ₸`, next }; } // «тысяч двадцать»

  let value, n = i;
  if (/^(полтор[аы]|полутора)$/.test(first.w)) [value, n] = [1.5, i + 1];
  else if (first.v === undefined) return null;
  else if (first.v === 1000) value = 1;
  else [value, n] = below1000(words, i);
  const half = is(/^жарым/, n) ? 1 : is(/^с$/, n) && is(/^половиной$/, n + 1) ? 2 : 0; // бес жарым мың, пять с половиной тысяч
  if (half) { value += 0.5; n += half; }

  if (at(n)?.v === 1000 && at(n).kind !== 'digits') {
    const { w, suffix } = words[n++];
    if (n === i + 1 && !/^(тысяч|тыщ|косар).+/.test(w) && !is(/^(тенге|тг|дейин)/, n)) return null; // одинокое «мың» — деньги, только если рядом «теңге»
    // «Бес мың бес жүз» — одно число, а в «жиырма мың алты адам» второе число уже про людей
    const [rest, end] = at(n)?.v < 1000 && !suffix && !half ? below1000(words, n) : [0, n];
    const tail = rest >= 100 && !PEOPLE.test(words[end]?.w ?? '');
    return { text: `${value * 1000 + (tail ? rest : 0)} ₸`, next: tail ? end : n };
  }

  const last = words[n - 1], clock = CLOCK.test(prev), counted = is(COUNTED, n);
  if (!Number.isInteger(value)) {
    if (is(/^(час|сагат)/, n)) return { text: String(value), next: n }; // полтора часа
    return half === 1 && value < 25 && (clock || pending === 'time' || last.w !== 'жарым') ? { text: `${value - 0.5}:30`, next: n } : null; // жеті жарымда = 7:30
  }
  if (value <= 24 && (clock || pending === 'time' || /^[вк]$/.test(prev)) && at(n)?.v < 60) { // в семь тридцать
    const [m, end] = below1000(words, n);
    if ((m >= 10 || words[n].w === '00') && !COUNTED.test(words[end]?.w ?? '') && words[end]?.v !== 1000) return { text: `${value}:${String(m).padStart(2, '0')}`, next: end };
  }
  if (first.kind === 'digits') return null;

  // Слова с двойным смыслом
  const { v, suffix } = first, kk = first.kind === 'kk', alone = n === i + 1;
  if (v === 1 && alone && !counted && !(clock && kk)) return null; // «один», «бір» чаще значат «какой-то»
  if (v === 10 && kk && !counted && !clock && (alone && suffix ? /^д/.test(suffix) : !kazakh)) return null; // русское «он», казахское «онда»
  if (v === 4 && kk && alone && !suffix && !first.sure && !counted && !clock && !(kazakh && pending === 'people' && i === 0)) return null; // торт
  return { text: last.suffix && value <= 24 ? `${value}-${last.suffix}` : String(value), next: n };
}

/** lang — язык беседы, pending — какой вопрос задал бот: от них зависит, «төрт» это или «торт». */
export function numerals(raw, lang, pending) {
  const s = String(raw ?? '')
    .replace(/(?<![\d.,:])([1-9]\d{0,2})[.,'’](\d{3})(?![\d.,]*\d)/g, '$1$2') // 20.000 -> 20000
    .replace(/(\d)(?:[кk](?![\p{L}\d])|\s[кk](?=\s*(?:$|[,.!?;]|тг|те[нң]ге|на\s)))/giu, '$1 тыс') // 7к; «на 2 к 19:00» не трогаем
    .replace(/(\d+)[.,](\d)\s*(?:тыс|тыщ|мы[нң])\p{L}*/giu, (_, a, b) => `${a}${b}00 ₸`) // 7,5 тыс -> 7500
    .replace(/(\d)(?=(?:мы[нң]|тыс|тыщ|тг|те[нң]ге|адам|к[иі]с[иі]|чел|перс))/giu, '$1 ') // 20мың
    .replace(/(?<=(?:на|для)\s+\d{1,2})[xх](?!\p{L})/giu, ' чел') // «бешбармак на 4х»
    .replace(/(?<!\p{L})[xх](?=\d)|(?<=\d)[xх](?=\s+(?!чел)\p{L})/giu, '') // «донер x2», «2х донер»
    .replace(new RegExp(`(?<!\\p{L})(?:пол|половин[аеуы])[\\s-]*(${HOURS.join('|')})(?:[ое]го|ьего)(?!\\p{L})`, 'giu'), // полседьмого -> 6:30
      (_, h) => `${HOURS.findIndex((x) => new RegExp(`^${x}$`, 'i').test(h)) || 12}:30`);

  const parts = s.split(/([\p{L}\d]+)/u); // нечётные — слова, чётные — всё между ними
  const words = parts.filter((_, k) => k % 2).map((x, k) => ({ ...read(x), joined: k > 0 && /^([^\S\n]+|-)$/.test(parts[k * 2]) }));
  let out = parts[0];
  for (let i = 0; i < words.length;) {
    const { text, next } = numberAt(words, i, lang === 'kk', pending) ?? { text: parts[i * 2 + 1], next: i + 1 };
    out += text + parts[next * 2];
    i = next;
  }
  return out.replace(/(\d) ноль[\s-]+ноль(?!\p{L})/giu, '$1:00');
}
