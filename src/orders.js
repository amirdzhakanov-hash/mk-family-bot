// Что видит менеджер: заказы, запросы гостей и вопросы. Файлы простые и временные: на бесплатном хостинге они очищаются при перезапуске.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { norm, stem } from './text.js';

const open = (name, empty) => {
  const file = join(process.env.DATA_DIR || join(import.meta.dirname, '../data'), `${name}.json`), data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : empty;
  return [data, () => writeFileSync(file, JSON.stringify(data, null, 1))];
};
const [orders, keepOrders] = open('orders', []);
const [asks, keepAsks] = open('requests', { wish: [], missing: [], question: [] }); // wish и missing: [текст, сколько раз]
const alike = (s) => norm(s).split(' ').map(stem).join(' '); // «паэлья» и «паэлью» — один запрос
const noPhones = (s) => s.replace(/\+?\d(?:[\s()-]*\d){9,}/g, '[номер скрыт]').replace(/\S*@\S+/g, '[почта скрыта]'); // телефоны и почту гостей не храним

export function saveOrder(order, user) {
  const id = (orders.at(-1)?.id ?? 0) + 1;
  orders.push({ id, createdAt: new Date().toISOString(), user, ...order, address: noPhones(order.address), notes: order.notes.map(noPhones) });
  if (orders.length > 500) orders.shift(); // храним последние
  keepOrders();
  return id;
}

// Из слов гостя открытая панель показывает только известную еду: там могли быть имена. Строки с большой буквы пишет сам бот: «Бюджет 500 ₸ на 1 человека»
const FOOD = `паэлья суши сашими устрицы омар лобстер краб икра фуагра стейк борщ окрошка солянка харчо рассольник пельмени вареники хинкали хачапури чебурек беляш пирожок шаурма шаверма хот-дог бургер пицца
паста спагетти карбонара лазанья ризотто равиоли тирамису мороженое чизкейк торт пончик круассан маффин вафли блины сырники омлет яичница каша салат винегрет фалафель хумус тако начос карри самса манты плов лагман бешбармак
куырдак баурсак донер шашлык кебаб утка индейка кролик свинина форель лосось креветки мидии кальмар осьминог грибы картофель гречка кимчи кимпаб рамен удон суп чай кофе матча какао пиво вино водка коньяк виски шампанское
коктейль смузи морс компот лимонад кола пепси фанта спрайт квас кумыс шубат айран арбуз дыня клубника шоколад конфеты`.split(/\s/).map((t) => [t, stem(norm(t))]);
const foodIn = (text) => { const words = norm(text).split(/[^а-я-]+/); return FOOD.filter(([, st]) => words.some((w) => stem(w) === st || (st.length > 4 && w.startsWith(st)))).map(([t]) => t); };
function foods(rows) {
  const sums = new Map(); let other = 0;
  for (const [text, n] of rows) {
    const shown = /^[A-ZА-Я]/.test(text) ? [text] : foodIn(text);
    if (!shown.length) other += n;
    for (const t of shown) sums.set(t, (sums.get(t) ?? 0) + n);
  }
  return [...top([...sums]), ...(other ? [['другое, текст виден с ключом', other]] : [])];
}
const top = (list) => [...list].sort((a, b) => b[1] - a[1]).slice(0, 15);

/** kind: wish — что просят, missing — чего не нашлось, question — вопрос оператору. */
export function saveAsk(kind, text, user) {
  const list = asks[kind];
  if (kind === 'question') { list.unshift({ at: new Date().toISOString(), user, text: noPhones(text) }); list.length = Math.min(list.length, 100); } else {
    const row = list.find(([t]) => alike(t) === alike(text));
    if (row) row[1]++; else if (list.length < 1000) list.push([text, 1]);
  }
  keepAsks();
}

/** Без ключа оператора панель открыта для показа: адреса, пожелания и вопросы гостей в ней скрыты. */
export function panel(full) {
  const guest = (user) => full && { guest: user.slice(-4) }; // метка, чтобы связать вопрос и заказ одного гостя
  const show = ({ user, ...o }) => ({ ...o, ...guest(user), channel: user.startsWith('wa:') ? 'WhatsApp' : 'веб-чат', ...(!full && { address: o.mode === 'delivery' ? 'адрес скрыт' : o.address, notes: o.notes.length ? ['пожелания скрыты'] : [] }) });
  return { full, orders: [...orders].reverse().map(show), wish: top(asks.wish), missing: full ? top(asks.missing) : foods(asks.missing), questions: full ? asks.question.map(({ at, user, text }) => ({ at, text, ...guest(user) })) : asks.question.length };
}
