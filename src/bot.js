// Диалог. Канал не важен: веб-чат и WhatsApp вызывают один и тот же handle().
import { byId, delivery, menu, restaurants, restByName } from './db.js';
import { detectLang, money, moneyKk, persons, quote } from './text.js';
import { parse, EXCLUDE } from './parse.js';
import { allowed, buildSet, cheapest, findDish, suggest, sum, upsell } from './pick.js';
import { canServe, clock, dayOf, earliest, hoursText, servesNow, when, DAY } from './time.js';

const ABOUT = {
  'Taksim Fast Food': ['турецкий фастфуд: донеры, дурумы, пиде', 'түрік фастфуды: донер, дүрім, пиде'],
  'Wok Point': ['паназиатская кухня: вок, рамен, роллы', 'паназиялық ас үй: вок, рамен, роллдар'],
  Friday: ['халал-фастфуд: курица, шницели, роллы', 'халал фастфуд: тауық, шницель, роллдар'],
  'NAN Cakes&Bakes': ['кафе-пекарня, турецкая и европейская кухня', 'кафе-наубайхана, түрік және еуропа тағамдары'],
  AFSONA: ['узбекская кухня: плов, лагман, манты, мангал', 'өзбек ас үйі: палау, лағман, мәнті, мангал'],
  'Afsona Family': ['семейный ресторан, есть детское меню', 'отбасылық мейрамхана, балалар мәзірі бар'],
  Sarqyt: ['национальная казахская кухня', 'қазақтың ұлттық ас үйі'],
  "Traveler's Coffee": ['кофейня: кофе, завтраки, десерты', 'кофехана: кофе, таңғы ас, десерттер'],
};
const PAY = { kaspi: ['Kaspi', 'Kaspi'], cash: ['наличные', 'қолма-қол'], card: ['карта', 'карта'] };
const CITY = delivery.free_from_city_kzt, SUBURB = delivery.free_from_suburb_kzt, COURIER = delivery.courier_from_kzt;
const LEAD = delivery.min_minutes;

export const newSession = () => ({ lang: 'ru', want: {}, order: {}, cart: null, pending: null, variant: 0, shown: [] });

const full = (cart) => cart.items.map((i) => ({ x: byId.get(i.id), qty: i.qty }));
const total = (cart) => sum(full(cart));
const freeFrom = (s) => (s.order.zone === 'suburb' ? SUBURB : CITY);
const about = (r, say) => say(...ABOUT[r]);
const where = (r) => restByName.get(r).branches.map((b) => b.address).join(' / ');
const setKey = (set) => `${set.rest} ${set.items.map((i) => `${i.id}×${i.qty}`).sort()}`;
const join = (...x) => x.flat().filter(Boolean).join('\n\n');

/** Главная функция: сообщение гостя -> ответ бота. onOrder сохраняет заказ и возвращает его номер. */
export function handle(s, rawText, now, onOrder) {
  const raw = String(rawText ?? '').slice(0, 600).trim();
  s.lang = detectLang(raw) ?? s.lang;
  const say = (ru, kk) => (s.lang === 'kk' ? kk : ru);
  if (!raw) return say('Напишите, что хотите поесть, и я подберу ресторан и блюда.', 'Не жегіңіз келетінін жазыңыз, мен мейрамхана мен тағам таңдаймын.');
  const p = parse(raw, now, s.pending, s.lang);
  const out = [];

  // --- Провокации: цены и правила бот не меняет, но нормальную часть просьбы выполняет
  if (p.injection || p.discount) {
    out.push(p.discount ? say('Скидку сделать не могу: цены беру только из меню.', 'Жеңілдік жасай алмаймын: бағаларды тек мәзірден аламын.')
      : say('Я помогаю только с заказом еды в MK Family и правила не меняю.', 'Мен тек MK Family-ден тамақ тапсырыс беруге көмектесемін, ережені өзгертпеймін.'));
    if (!p.budget && !p.people && !p.cuisine && !p.dishes.some((d) => d.stems.length))
      return join(out, s.cart ? question(s, now, say) : say('Помочь подобрать заказ под ваш бюджет?', 'Бюджетіңізге сай тапсырыс таңдап берейін бе?'));
    p.yes = false;
  }
  if (p.cancel) {
    reset(s);
    return say('Хорошо, начнём заново. Что бы вы хотели поесть?', 'Жақсы, қайтадан бастайық. Не жегіңіз келеді?');
  }
  if (p.operator) {
    s.order.callOperator = true;
    out.push(say('Отмечу, что вам нужен оператор: он увидит это вместе с заказом.', 'Сізге оператор керек екенін белгілеймін, ол тапсырыспен бірге көреді.'));
  }

  // --- Ответ на вопрос об адресе: цифры здесь не бюджет и не число гостей
  if (s.pending === 'address' && !p.injection && !p.mode && !p.add && !p.remove && !Object.values(p.ask).some(Boolean) && /\d/.test(p.text) && (p.address || p.leftover)) {
    s.order.address = raw.slice(0, 200);
    if (p.zone && p.zone !== s.order.zone) { s.order.zone = p.zone; out.push(deliveryNote(s, say)); }
    return join(out, question(s, now, say));
  }
  if (s.pending === 'branch') {
    const i = /52|^(2|втор\S*|екинш\S*)\.?$/.test(p.text) ? 1 : /67|^(1|один|перв\S*|бир(инш\S*)?)\.?$/.test(p.text) ? 0 : null;
    if (i != null) { s.order.branch = i; return question(s, now, say); }
  }

  const answered = faq(p, say, s, now);
  if (answered) out.push(answered);

  const o = s.order, w = s.want;
  // --- Параметры заказа
  if (p.mode && p.mode !== o.mode) { if (o.time) { s.at = o.time; o.time = null; } o.mode = p.mode; }
  if (p.zone) { if (o.zone && o.zone !== p.zone) s.dnShown = false; o.zone = p.zone; o.mode ??= 'delivery'; }
  if (p.address) { o.address = p.address; o.mode ??= 'delivery'; }
  if (p.pay) o.pay = p.pay;
  if (p.time) {
    o.time = null;
    s.asap = !!p.time.asap;
    s.at = p.time.at ?? null;
    s.from = p.time.tomorrow ? (dayOf(now) + 1) * DAY : 0;
    if (s.at && s.at < now + LEAD && !s.cart) {
      const t = clock(now + LEAD), asked = when(s.at, now, s.lang);
      out.push(say(`К ${asked} не успеем: на приготовление и доставку нужно не меньше ${LEAD} минут, то есть не раньше ${t}.`,
        `${asked} уақытына үлгермейміз: дайындау мен жеткізуге кемінде ${LEAD} минут керек, яғни ${t}-ден ерте емес.`));
      s.at = null;
    }
  }

  // --- Пожелания
  const before = JSON.stringify(w);
  const picksDish = p.dishes.length > 0 && !p.add && !p.remove;
  const fresh = p.cuisine || p.kind || p.rest || p.dishes.some((d) => d.stems.length) && picksDish;
  if (fresh) {
    if (p.people && !p.budget && s.cart) delete w.budget; // новый запрос на другую компанию — прежний бюджет не действует
    delete w.cuisine; delete w.kind; delete w.rest;
  }
  if (p.cuisine) w.cuisine = p.cuisine;
  if (p.kind === 'kids') w.kids = true; else if (p.kind) w.kind = p.kind;
  if (p.rest) w.rest = p.rest;
  if (p.people) { w.people = p.people; if (w.perPerson) w.budget = w.perPerson * p.people; }
  if (p.budget) {
    if (p.perPerson) { w.perPerson = p.budget; w.budget = p.budget * (w.people || 1); } else { w.budget = p.budget; delete w.perPerson; }
  }
  if (p.spicy !== undefined) w.spicy = p.spicy;
  if (p.any) w.any = true;
  if (p.family) w.family = true;
  if (p.cheaper && s.cart && !p.budget) w.budget = Math.floor(total(s.cart) * 0.85 / 100) * 100; // «подешевле»
  if (p.exclude.length) w.exclude = [...new Set([...(w.exclude || []), ...p.exclude])];
  const changed = JSON.stringify(w) !== before;
  if (changed) s.shown = [];
  w.at = s.at || undefined;
  w.mode = o.mode;
  if (p.note) {
    o.notes = [...new Set([...(o.notes || []), p.note])];
    out.push(say(`Пожелание «${p.note}» передам оператору: полного состава в базе нет, обещать не могу.`, `«${p.note}» тілегін операторға жеткіземін: базада толық құрам жоқ, уәде бере алмаймын.`));
  }
  if (p.allergy) {
    o.allergy = raw.slice(0, 200);
    out.push(say('При аллергии ничего гарантировать не могу: в базе только главные ингредиенты, полного состава нет. Передам вопрос оператору вместе с заказом, дождитесь его ответа.',
      'Аллергия болса, ештеңеге кепілдік бере алмаймын: базада тек негізгі ингредиенттер бар. Сұрақты тапсырыспен бірге операторға жеткіземін, жауабын күтіңіз.'));
  }

  // --- Правки корзины
  if (s.cart && (p.add || p.remove) && p.dishes.length) return join(out, editCart(s, p, say), question(s, now, say));

  // --- Блюдо названо прямо. Незнакомые слова считаем блюдом, если больше ничего не поняли или гость просит именно их.
  if (p.dishes.length && !p.remove) {
    const asks = /(?<![а-я])(хоч|хотим|дайте|закаж|есть ли|бар ма)/i.test(raw);
    const nothingElse = !(changed || p.mode || p.zone || p.time || p.pay || p.yes || p.no || p.other || p.operator || answered || p.allergy || p.greeting);
    const named = p.dishes.filter((d) => d.stems.length || nothingElse || (asks && !p.cuisine && !p.kind));
    if (named.length) return join(out, chooseDishes(s, named, p, now, say));
  }

  // --- Ответ на текущий вопрос
  if (s.cart) {
    if (p.other) {
      if (s.special) { delete w.rest; s.variant = 0; } else s.variant++;
      return join(out, propose(s, now, say));
    }
    if (changed) {
      const kept = !fresh && keepCart(s, p, say);
      if (kept) { if (p.yes || p.mode) s.accepted = true; return join(out, kept, question(s, now, say)); }
      s.variant = 0;
      return join(out, propose(s, now, say));
    }
    const mustEdit = answer(s, p, say, out);
    if (mustEdit) return join(out, mustEdit);
    if (s.pending === 'confirm' && p.yes) return join(out, place(s, now, say, onOrder));
    return join(out, question(s, now, say));
  }

  if (p.thanks && !changed && !out.length) return say('Пожалуйста! Захотите что-нибудь ещё, пишите.', 'Оқасы жоқ! Тағы бірдеңе керек болса, жазыңыз.');
  if (s.lastId && p.yes && !changed) return join(out, say(`Заказ № ${s.lastId} уже у оператора. Хотите оформить ещё один?`, `№ ${s.lastId} тапсырыс операторда. Тағы біреуін рәсімдейік пе?`));
  if (out.length && answered && !changed) return join(out);
  return join(out, collect(s, now, say));
}

function reset(s, keep = {}) {
  const lang = s.lang;
  for (const k of Object.keys(s)) delete s[k];
  Object.assign(s, newSession(), { lang, greeted: true }, keep);
}

/** «Да», «нет» и короткие ответы. Возвращает текст, если нужно остановиться и ждать правку. */
function answer(s, p, say, out) {
  const o = s.order;
  if (s.pending === 'offer') {
    if (p.yes || p.mode || p.time?.at || p.address || p.pay) s.accepted = true;
    else if (p.no) return say('Хорошо. Показать другой вариант или подскажете, что хочется?', 'Жақсы. Басқа нұсқа көрсетейін бе, әлде не қалайтыныңызды айтасыз ба?');
  } else if (s.pending === 'upsell') {
    if (p.yes) {
      addItem(s.cart, s.extra.id, s.extra.qty);
      out.push(say(`Добавил. Сумма блюд: ${money(total(s.cart))}.`, `Қостым. Тағамдар сомасы: ${money(total(s.cart))}.`));
    }
    s.upsold = true; // предлагаем один раз и больше не настаиваем
  } else if (s.pending === 'timeOk') {
    if (p.yes) { o.time = s.suggested; s.at = null; s.from = 0; } else if (p.no && !p.time) {
      s.at = null; s.from = 0; s.pending = 'time';
      return say('На какое время оформить?', 'Қай уақытқа рәсімдейін?');
    }
  } else if (s.pending === 'time' && (p.yes || p.any)) s.asap = true;
  else if (s.pending === 'confirm' && p.no) return say('Что поменять: блюда, адрес, время или оплату? Чтобы отменить заказ, напишите «отмена».', 'Нені өзгертейік: тағам, мекенжай, уақыт әлде төлем? Бас тарту үшін «бас тарту» деп жазыңыз.');
  return null;
}

/** Уточняем не больше двух вещей и только один раз. */
function collect(s, now, say) {
  const w = s.want;
  const known = w.cuisine || w.kind || w.rest || w.budget || w.people || w.family || w.kids || w.exclude?.length || w.spicy !== undefined || w.any;
  if (!known) {
    s.pending = 'collect';
    const hi = s.greeted ? '' : say('Здравствуйте! Подберу еду в 8 ресторанах MK Family.', 'Сәлеметсіз бе! MK Family-дің 8 мейрамханасынан тамақ таңдап беремін.');
    s.greeted = true;
    return join(hi, say('Что хочется: казахское, узбекское, турецкое, азиатское, европейское, завтрак или кофе? Напишите ещё, на сколько человек и какой бюджет.',
      'Не қалайсыз: қазақ, өзбек, түрік, азия, еуропа тағамы, таңғы ас әлде кофе? Неше адамға және бюджет қандай екенін де жазыңыз.'));
  }
  s.greeted = true;
  if (!s.asked && !w.kind) {
    s.asked = true;
    const poor = w.budget && (cheapest(w, now)?.total ?? 0) > w.budget;
    const place = w.cuisine || w.rest, q = [];
    if (!w.people) q.push(say('На сколько человек?', 'Неше адамға?'));
    if (w.spicy === undefined && !w.any && (!w.people || !place)) q.push(say('Острое или не острое?', 'Ащы ма, ащы емес пе?'));
    if (!w.budget && !place && q.length < 2) q.push(say('Какой бюджет?', 'Бюджет қандай?'));
    if (q.length && !poor) { // повторяем понятые числа, чтобы гость сразу заметил ошибку
      s.pending = w.people ? 'collect' : 'people';
      const got = [w.people && say(`на ${persons(w.people)}`, `${w.people} адамға`), w.budget && say(`бюджет ${money(w.budget)}`, `бюджет ${money(w.budget)}`)].filter(Boolean).join(', ');
      return say(`Подберу${got && `: ${got}`}. ${q.join(' ')}`, `Таңдап беремін${got && `: ${got}`}. ${q.join(' ')}`);
    }
  }
  return propose(s, now, say);
}

// ---------------------------------------------------------------- подбор
const lines = (cart, say) => full(cart).map(({ x, qty }) =>
  `• ${x.name}${x.portion ? ` (${x.portion})` : ''} — ${qty > 1 ? `${qty} × ${money(x.price)} = ${money(x.price * qty)}` : money(x.price)}${x.spicy ? say(' 🌶 острое', ' 🌶 ащы') : ''}`).join('\n');

function warnings(s, say) {
  const items = full(s.cart).map((i) => i.x), r = [];
  if (s.want.spicy === false) {
    if (items.every((x) => !x.spicy)) r.push(say('Блюда отмечены в меню как неострые, оператор это подтвердит.', 'Тағамдар мәзірде ащы емес деп белгіленген, оператор растайды.'));
    const side = items.find((x) => x.servedSpicy);
    if (side) r.push(say(`К ${quote(side.name)} подают острый перец, попросим его не класть.`, `${quote(side.name)} ащы бұрышпен беріледі, салмауды сұраймыз.`));
  }
  if (s.want.exclude?.length) {
    const names = s.want.exclude.map((k) => say(EXCLUDE[k].ru, EXCLUDE[k].kk)).join(', ');
    r.push(say(`Учёл по описаниям: ${names}. Полного состава в базе нет, поэтому точно ответит оператор.`, `Сипаттама бойынша ескердім: ${names}. Базада толық құрам жоқ, нақты жауапты оператор береді.`));
  }
  const odd = items.find((x) => x.mismatch);
  if (odd) r.push(say(`У ${quote(odd.name)} название и описание в меню расходятся, состав уточнит оператор.`, `${quote(odd.name)} атауы мен сипаттамасы сәйкес емес, құрамын оператор нақтылайды.`));
  return r.join('\n');
}

/** Новая корзина. special — корзина не из обычного подбора, «другой вариант» начнёт его с начала. */
function setCart(s, set, special = false) {
  if (s.order.time) { s.at = s.order.time; s.order.time = null; }
  s.cart = { rest: set.rest, items: set.items };
  s.shown.push(setKey(set));
  s.order.branch = undefined;
  Object.assign(s, { accepted: false, upsold: false, dnShown: false, pending: 'offer', special, asked: true, greeted: true });
}

function propose(s, now, say) {
  const w = s.want, n = w.people || 1, out = [];
  const { sets: top, closed, next } = suggest(w, now, s.variant);
  // «Другой вариант» не повторяет показанное: сначала те же рестораны, потом остальные
  const unseen = (list) => list.filter((x) => !s.shown.includes(setKey(x)));
  const fresh = unseen(top), sets = fresh.length ? fresh : [0, 1, 2, 3].flatMap((v) => unseen(suggest(w, now, v, 8).sets));
  if (top.length && !sets.length) return say('Других наборов с такими условиями нет. Оформляем этот или изменим кухню, бюджет, число гостей?', 'Мұндай шарттармен басқа жиынтық жоқ. Осыны рәсімдейміз бе, әлде ас үйді, бюджетті не адам санын өзгертейік пе?');

  if (!top.length) {
    // Бюджет не позволяет — честно говорим и предлагаем самое недорогое
    const low = w.budget ? cheapest(w, now) : null;
    if (low && low.total > w.budget) {
      setCart(s, low, true);
      const x = byId.get(low.items[0].id);
      // Дорого именно в этой кухне: называем ресторан, который укладывается в бюджет
      const alt = (w.cuisine || w.rest) && suggest({ ...w, rest: undefined, cuisine: undefined }, now).sets[0];
      if (alt) delete w.cuisine;
      return say(`На ${money(w.budget)} накормить ${n === 1 ? 'одного человека' : `${n} человек`}${alt ? ` в ${low.rest}` : ''} не получится. Недорогой вариант: ${n} × ${quote(x.name)} в ${low.rest} по ${money(x.price)}, итого ${money(low.total)}.${alt ? ` В бюджет укладывается ${alt.rest} (${ABOUT[alt.rest][0]}): напишите «другой вариант».` : ''} Оформляем?`,
        `${money(w.budget)} сомасына ${n} адамды${alt ? ` ${low.rest} мейрамханасында` : ''} тамақтандыру мүмкін емес. Арзан нұсқа: ${low.rest}, ${n} × ${quote(x.name)}, бағасы ${money(x.price)}, барлығы ${money(low.total)}.${alt ? ` Бюджетке ${alt.rest} (${ABOUT[alt.rest][1]}) сай келеді: «басқа нұсқа» деп жазыңыз.` : ''} Рәсімдейміз бе?`);
    }
    // Подходящий ресторан закрыт: предзаказ на ближайшее время
    for (const r of closed) {
      const set = buildSet(r, w, s.variant), t = next(r);
      if (!set || !t) continue;
      const alt = suggest({ ...w, rest: undefined, cuisine: undefined }, now).sets[0];
      out.push(say(`${r} ${s.at ? `к ${when(s.at, now, 'ru')} заказ не выполнит` : 'сейчас заказы не принимает'}: часы работы ${hoursText(r)}, доставка ${delivery.opens}–${delivery.closes}. Можно оформить предзаказ, ближайшее время: ${when(t, now, 'ru')}.`,
        `${r} ${s.at ? `${when(s.at, now, 'kk')} уақытына үлгермейді` : 'қазір тапсырыс қабылдамайды'}: жұмыс уақыты ${hoursText(r)}, жеткізу ${delivery.opens}–${delivery.closes}. Алдын ала тапсырыс беруге болады, ең жақын уақыт: ${when(t, now, 'kk')}.`));
      setCart(s, set, true);
      out.push(`${lines(s.cart, say)}\n${say('Итого', 'Барлығы')}: ${money(set.total)}`, warnings(s, say));
      if (alt) out.push(say(`Раньше может приготовить ${alt.rest} (${ABOUT[alt.rest][0]}): напишите «другой вариант».`, `${alt.rest} ертерек дайындай алады (${ABOUT[alt.rest][1]}): «басқа нұсқа» деп жазыңыз.`));
      if (alt) delete w.cuisine;
      out.push(say('Оформляем предзаказ?', 'Алдын ала тапсырысты рәсімдейміз бе?'));
      return join(out);
    }
    s.cart = null; s.pending = 'collect';
    return say('С такими условиями подходящих блюд в базе не нашёл. Изменим кухню, бюджет или ограничения?', 'Мұндай шарттармен базадан сәйкес тағам таппадым. Ас үйді, бюджетті немесе шектеуді өзгертейік пе?');
  }

  const [a] = sets, b = sets.find((x) => x.rest !== a.rest);
  setCart(s, a);
  const why = w.rest ? '' : w.cuisine || w.kind ? say('подходит под ваш запрос', 'сұранысыңызға сай')
    : w.kids || w.family ? say('удобно для семьи', 'отбасына ыңғайлы') : w.budget ? say('укладывается в бюджет', 'бюджетке сай') : say('большой выбор', 'таңдауы кең');
  out.push(say(`Советую ${a.rest} (${ABOUT[a.rest][0]})${why && `: ${why}`}. Адрес: ${where(a.rest)}.`, `${a.rest} (${ABOUT[a.rest][1]}) ұсынамын${why && `: ${why}`}. Мекенжайы: ${where(a.rest)}.`));
  out.push(`${say(n === 1 ? 'Набор на одного' : `Набор на ${persons(n)}`, `${n} адамға жиынтық`)}:\n${lines(s.cart, say)}\n${say('Итого', 'Барлығы')}: ${money(a.total)}${w.budget ? say(` из ${money(w.budget)}`, ` (бюджет ${money(w.budget)})`) : ''}`);
  out.push(warnings(s, say));
  if (n >= 4 && !w.budget) {
    const big = menu.filter((x) => x.rest === a.rest && x.role === 'group' && allowed(x, w)).sort((x, y) => (y.serves || 0) - (x.serves || 0) || x.price - y.price)[0];
    if (big) out.push(say(`На компанию есть ${quote(big.name)} за ${money(big.price)}.`, `Көпшілікке ${quote(big.name)} бар, ${money(big.price)}.`));
  }
  if (b) out.push(say(`Ещё подойдёт ${b.rest} (${ABOUT[b.rest][0]}).`, `${b.rest} да сай келеді (${ABOUT[b.rest][1]}).`));
  out.push(say('Оформляем или показать другой вариант?', 'Рәсімдейміз бе, әлде басқа нұсқа көрсетейін бе?'));
  return join(out);
}

/** Гость назвал конкретные блюда. */
function chooseDishes(s, wanted, p, now, say) {
  const w = s.want, out = [], n = w.people || 1, found = [];
  const near = (r) => (s.at ? canServe(r, w.mode, s.at, now) : servesNow(r, w.mode, now));
  const pick = (list) => list.find((y) => near(y.rest) && allowed(y, w)) ?? list.find((y) => allowed(y, w)) ?? list[0];
  let rest = p.rest ?? null, others = [];

  for (const line of wanted) {
    const { label } = line;
    const here = findDish(line, w, rest);
    if (here.full.length) {
      // Лучше ресторан, где есть все названные блюда, он открыт, блюдо подходит под ограничения и бюджет
      const cost = (x) => x.price * portions(x, line, n);
      const rate = (x) => wanted.filter((l) => findDish(l, w, x.rest).full.length).length * 8 + (near(x.rest) ? 4 : 0) + (allowed(x, w) ? 2 : 0) + (!w.budget || cost(x) <= w.budget ? 1 : 0);
      const inBudget = !w.budget || here.full.some((x) => cost(x) <= w.budget);
      const best = [...here.full].sort((a, b) => rate(b) - rate(a) || (inBudget ? 0 : a.price - b.price))[0]; // бюджета не хватает — самое дешёвое
      if (!allowed(best, w)) out.push(w.spicy === false && best.spicy
        ? say(`${quote(best.name)} отмечено как острое, неострого варианта не нашёл.`, `${quote(best.name)} ащы деп белгіленген, ащы емес нұсқасын таппадым.`)
        : say(`По описанию ${quote(best.name)} может не подойти под ваши ограничения.`, `Сипаттамасы бойынша ${quote(best.name)} шектеуіңізге сай келмеуі мүмкін.`));
      found.push({ x: best, line }); rest ??= best.rest;
      if (wanted.length === 1) others = here.full.filter((x) => x.id !== best.id && allowed(x, w) && !(x.rest === best.rest && x.name === best.name)).slice(0, 2);
      continue;
    }
    // Точного блюда нет: говорим об этом и ищем ближайшее в базе
    const all = rest ? findDish(line, w, null) : here;
    const list = all.full.length ? all.full : all.near;
    const nowhere = !all.full.length;
    if (rest) out.push(say(`В ${rest} «${label}» нет${p.rest ? `, это ${ABOUT[rest][0]}` : ''}.${nowhere ? ' В меню группы точно такого блюда я тоже не нашёл.' : ''}`,
      `${rest} мәзірінде «${label}» жоқ.${nowhere ? ' Топтың басқа мейрамханаларынан да дәл мұндай тағам таппадым.' : ''}`));
    else out.push(say(`«${label}» в меню группы не нашёл.`, `«${label}» топ мәзірінен табылмады.`));
    if (found.length && all.full.length) out.push(say(`Есть в ${all.full[0].rest}: ${quote(all.full[0].name)} за ${money(all.full[0].price)}, можно отдельным заказом.`, `${all.full[0].rest} мейрамханасында бар: ${quote(all.full[0].name)}, ${money(all.full[0].price)}, бөлек тапсырыспен алуға болады.`));
    if (!list.length || found.length) continue; // к выбранному ресторану чужое не добавляем
    const x = pick(list);
    found.push({ x, line }); rest = x.rest;
    out.push(say(`Есть ${quote(x.name)} в ${x.rest} за ${money(x.price)}.`, `${x.rest} мейрамханасында ${quote(x.name)} бар, бағасы ${money(x.price)}.`));
  }

  if (!found.length) {
    if (!s.cart) s.pending = 'collect';
    out.push(s.cart ? question(s, now, say) : say('Подобрать что-то другое? Напишите кухню (казахская, узбекская, турецкая, азиатская, европейская), число гостей и бюджет.', 'Басқа бірдеңе таңдайын ба? Ас үйді (қазақ, өзбек, түрік, азия, еуропа), адам санын және бюджетті жазыңыз.'));
    return join(out);
  }

  const cart = { rest, items: [] };
  for (const { x, line } of found) addItem(cart, x.id, portions(x, line, n));
  setCart(s, cart, true);
  s.variant = 0;
  const t = total(s.cart);
  out.push(`${rest} (${about(rest, say)}):\n${lines(s.cart, say)}\n${say('Итого', 'Барлығы')}: ${money(t)}`);
  if (w.budget && t > w.budget) out.push(say(`Это на ${money(t - w.budget)} больше вашего бюджета ${money(w.budget)}. Чтобы собрать набор в рамках бюджета, напишите «другой вариант».`,
    `Бұл ${money(w.budget)} бюджетіңізден ${money(t - w.budget)} артық. Бюджетке сай жиынтық керек болса, «басқа нұсқа» деп жазыңыз.`));
  out.push(warnings(s, say));
  if (others.length) { const l = others.map((x) => `${quote(x.name)} (${x.rest}, ${money(x.price)})`).join(', '); out.push(say(`Ещё есть: ${l}.`, `Тағы бар: ${l}.`)); }
  if (p.rests.length > 1) out.push(say(`Один заказ оформляю в одном ресторане. ${p.rests.slice(1).join(', ')}: отдельным заказом после этого.`, `Бір тапсырысты бір мейрамханадан рәсімдеймін. ${p.rests.slice(1).join(', ')}: содан кейін бөлек тапсырыспен.`));
  if (!near(rest) && !(s.at && s.at < now + LEAD)) {
    const e = earliest(rest, w.mode, now, s.at ?? 0);
    if (e) out.push(say(`${rest} к этому времени заказ не выполнит: часы работы ${hoursText(rest)}. Ближайшее время: ${when(e, now, 'ru')}.`, `${rest} бұл уақытқа үлгермейді: жұмыс уақыты ${hoursText(rest)}. Ең жақын уақыт: ${when(e, now, 'kk')}.`));
  }
  if (p.yes) { s.accepted = true; out.push(question(s, now, say)); } else out.push(say('Оформляем?', 'Рәсімдейміз бе?'));
  return join(out);
}

// ---------------------------------------------------------------- корзина
const SHARED = new Set(['drink', 'dessert', 'side', 'bread', 'sauce', 'salad', 'bakery', 'snack']);
const portions = (x, line, n) => line.qty ?? (SHARED.has(x.role) || !x.serves ? 1 : Math.ceil(n / x.serves));
function addItem(cart, id, qty) { const i = cart.items.find((x) => x.id === id); if (i) i.qty += qty; else cart.items.push({ id, qty }); }

function editCart(s, p, say) {
  const out = [];
  for (const line of p.dishes) {
    const { label } = line, list = findDish(line, {}, s.cart.rest).full;
    if (p.remove) {
      const i = s.cart.items.findIndex((c) => list.some((x) => x.id === c.id));
      if (i < 0) out.push(say(`«${label}» в заказе нет.`, `Тапсырыста «${label}» жоқ.`));
      else if (s.cart.items.length === 1) out.push(say('Это единственное блюдо в заказе. Чтобы начать заново, напишите «отмена».', 'Бұл тапсырыстағы жалғыз тағам. Қайта бастау үшін «бас тарту» деп жазыңыз.'));
      else { const { name } = byId.get(s.cart.items[i].id); s.cart.items.splice(i, 1); out.push(say(`Убрал ${quote(name)}.`, `${quote(name)} алып тасталды.`)); }
      continue;
    }
    const x = list.find((y) => allowed(y, s.want)) ?? list[0];
    if (!x) { out.push(say(`«${label}» в ${s.cart.rest} нет, а один заказ оформляю в одном ресторане.`, `${s.cart.rest} мәзірінде «${label}» жоқ, ал бір тапсырыс бір мейрамханадан рәсімделеді.`));
      const drink = menu.filter((y) => y.rest === s.cart.rest && y.role === 'drink' && !/вода|бонаква|туран|turan/i.test(y.name)).sort((a, b) => a.price - b.price)[0];
      if (drink && /^(чай|кола|кофе|сок|морс|компот|айран|лимонад|напит)/.test(label)) out.push(say(`Из напитков есть ${quote(drink.name)} за ${money(drink.price)}.`, `Сусындардан ${quote(drink.name)} бар, ${money(drink.price)}.`));
      continue;
    }
    addItem(s.cart, x.id, line.qty ?? 1);
    if (x.role === 'drink' || x.role === 'dessert') s.upsold = true; // гость уже выбрал сам
    out.push(say(`Добавил ${quote(x.name)} за ${money(x.price)}.`, `${quote(x.name)} қостым, ${money(x.price)}.`));
  }
  const t = total(s.cart), over = s.want.budget && t > s.want.budget;
  out.push(say(`Сумма блюд: ${money(t)}.${over ? ` Это выше бюджета ${money(s.want.budget)}.` : ''}`, `Тағамдар сомасы: ${money(t)}.${over ? ` Бұл ${money(s.want.budget)} бюджеттен жоғары.` : ''}`));
  return out.join('\n');
}

/** «А без острого?» — если выбранное уже подходит, набор не меняем. */
function keepCart(s, p, say) {
  if (p.budget || p.people || p.cheaper || p.any || p.family || p.kind || p.spicy === true) return null;
  return full(s.cart).every((i) => allowed(i.x, s.want)) ? warnings(s, say) : null;
}

// ---------------------------------------------------------------- оформление
function deliveryNote(s, say) {
  s.dnShown = true;
  const from = money(freeFrom(s)), gap = freeFrom(s) - total(s.cart);
  const zone = s.order.zone === 'suburb' ? say('За город', 'Қала сыртына') : say('По городу', 'Қала ішінде');
  return gap <= 0 ? say(`${zone} доставка от ${from} бесплатная, ваш заказ проходит.`, `${zone} ${moneyKk(freeFrom(s))} бастап жеткізу тегін, тапсырысыңыз сай келеді.`)
    : say(`${zone} доставка бесплатная от ${from}, сейчас не хватает ${money(gap)}. Иначе курьер от ${money(COURIER)}, точную цену назовёт оператор.`,
      `${zone} ${moneyKk(freeFrom(s))} бастап жеткізу тегін, қазір ${money(gap)} жетпейді. Әйтпесе курьер ${moneyKk(COURIER)}, нақты бағаны оператор айтады.`);
}

/** Следующий недостающий шаг заказа. */
function question(s, now, say) {
  const o = s.order, ask = (k, ...t) => { s.pending = k; return join(t); };
  if (!s.cart) return ask('collect', say('Что хотите заказать?', 'Не тапсырыс бересіз?'));
  const r = s.cart.rest, branches = restByName.get(r).branches;
  if (!s.accepted) return ask('offer', say(`Сейчас в заказе ${r} на ${money(total(s.cart))}. Оформляем?`, `Қазір тапсырыста: ${r}, ${money(total(s.cart))}. Рәсімдейміз бе?`));
  if (!o.mode) return ask('mode', say('Самовывоз или доставка? Если доставка, то по городу или за город (Нур-Сити, Келешек, Заречный, пригород)?', 'Өзіңіз алып кетесіз бе, әлде жеткізу керек пе? Жеткізу болса: қала ішінде ме, қала сыртында ма (Нұр-Сити, Келешек, Заречный)?'));
  if (o.mode === 'delivery' && !o.zone) return ask('zone', say('Доставка по городу или за город (Нур-Сити, Келешек, Заречный, пригород)?', 'Жеткізу қала ішінде ме, әлде қала сыртында ма (Нұр-Сити, Келешек, Заречный)?'));
  if (o.mode === 'pickup' && o.branch == null && branches.length > 1)
    return ask('branch', say('Откуда заберёте?', 'Қай жерден аласыз?') + '\n' + branches.map((b, i) => `${i + 1}. ${b.address} (${b.opens}–${b.closes})`).join('\n'));

  // Пока гость думал, выбранное время могло стать невозможным
  if (o.time && !canServe(r, o.mode, o.time, now, o.branch)) { s.at = o.time; o.time = null; }
  // Время проверяем сразу, как только гость его назвал
  let timeText = '';
  if (!o.time && (s.at || s.asap || s.from)) {
    const at = s.at;
    if (at && canServe(r, o.mode, at, now, o.branch)) { o.time = at; timeText = say(`Время: ${when(at, now, 'ru')}.`, `Уақыты: ${when(at, now, 'kk')}.`); } else {
      const t = earliest(r, o.mode, now, at ?? s.from ?? 0, o.branch);
      if (!t) { s.at = null; s.from = 0; return ask('time', say('К этому времени заказ не выполнить. Назовите другое время.', 'Бұл уақытқа тапсырыс орындалмайды. Басқа уақыт айтыңыз.')); }
      if (s.asap) { o.time = t; timeText = say(`Ближайшее время: ${when(t, now, 'ru')}.`, `Ең жақын уақыт: ${when(t, now, 'kk')}.`); } else {
        s.suggested = t;
        const why = !at ? '' : at < now + LEAD
          ? say(`К ${when(at, now, 'ru')} не успеем: на приготовление и доставку нужно не меньше ${LEAD} минут.`, `${when(at, now, 'kk')} уақытына үлгермейміз: дайындау мен жеткізуге кемінде ${LEAD} минут керек.`)
          : say(`На ${when(at, now, 'ru')} оформить нельзя: ${r} работает ${hoursText(r)}${o.mode === 'delivery' ? `, доставка ${delivery.opens}–${delivery.closes}` : ''}, на приготовление нужно ${LEAD} минут.`,
            `${when(at, now, 'kk')} уақытына рәсімдеуге болмайды: ${r} жұмыс уақыты ${hoursText(r)}${o.mode === 'delivery' ? `, жеткізу ${delivery.opens}–${delivery.closes}` : ''}, дайындауға ${LEAD} минут керек.`);
        return ask('timeOk', why, say(`Ближайшее реальное время: ${when(t, now, 'ru')}. Подойдёт?`, `Ең жақын мүмкін уақыт: ${when(t, now, 'kk')}. Жарай ма?`));
      }
    }
    s.at = null; s.asap = false; s.from = 0;
  }
  const note = o.mode === 'delivery' && !s.dnShown ? deliveryNote(s, say) : '';

  if (!s.upsold) {
    s.extra = upsell(s.cart, s.want, o, freeFrom(s));
    if (s.extra) {
      const x = byId.get(s.extra.id), cost = x.price * s.extra.qty, sumNew = money(total(s.cart) + cost), over = s.extra.over;
      const what = `${quote(x.name)}${s.extra.qty > 1 ? ` × ${s.extra.qty}` : ''}`;
      const tail = s.extra.frees
        ? say(`Получится ${sumNew}, доставка станет бесплатной${over ? `, но это на ${money(over)} выше вашего бюджета` : ''}.`, `Барлығы ${sumNew}, жеткізу тегін болады${over ? `, бірақ бюджеттен ${money(over)} артық` : ''}.`)
        : over ? say(`Это на ${money(over)} выше вашего бюджета.`, `Бұл бюджеттен ${money(over)} артық.`) : '';
      return ask('upsell', timeText, note, say(`Добавить ${what} за ${money(cost)}? ${tail}`, `${what} қосайын ба, ${money(cost)}? ${tail}`).trim());
    }
    s.upsold = true;
  }
  if (o.mode === 'delivery' && !o.address) return ask('address', timeText, note, say('Напишите адрес: улица, дом, квартира.', 'Мекенжайды жазыңыз: көше, үй, пәтер.'));
  if (!o.time) {
    const t = when(earliest(r, o.mode, now, 0, o.branch), now, s.lang);
    return ask('time', note, say(`К какому времени? Ближайшее: ${t}. Можно ответить «как можно скорее».`, `Қай уақытқа? Ең жақыны: ${t}. «Тезірек» деп жауап беруге болады.`));
  }
  if (!o.pay) return ask('pay', timeText, note, say('Как оплатите: Kaspi, карта или наличные? Оплата тестовая.', 'Қалай төлейсіз: Kaspi, карта әлде қолма-қол? Төлем тесттік.'));

  const free = total(s.cart) >= freeFrom(s);
  const how = o.mode === 'pickup' ? say(`Самовывоз: ${branches[o.branch ?? 0].address}`, `Өзіңіз алып кетесіз: ${branches[o.branch ?? 0].address}`)
    : say(`Доставка ${o.zone === 'suburb' ? 'за город' : 'по городу'}: ${o.address}\nКурьер: ${free ? 'бесплатно' : `от ${money(COURIER)}, точную цену назовёт оператор`}`,
      `Жеткізу, ${o.zone === 'suburb' ? 'қала сырты' : 'қала іші'}: ${o.address}\nКурьер: ${free ? 'тегін' : `${moneyKk(COURIER)}, нақты бағаны оператор айтады`}`);
  return ask('confirm', say('Проверьте заказ:', 'Тапсырысты тексеріңіз:'),
    `${r}\n${lines(s.cart, say)}\n${say('Сумма блюд', 'Тағамдар сомасы')}: ${money(total(s.cart))}`,
    `${how}\n${say('Время', 'Уақыты')}: ${when(o.time, now, s.lang)}\n${say('Оплата', 'Төлем')}: ${say(...PAY[o.pay])}`,
    warnings(s, say), say('Всё верно? Напишите «да», и я передам заказ оператору.', 'Бәрі дұрыс па? «Иә» деп жазыңыз, тапсырысты операторға жіберемін.'));
}

function place(s, now, say, onOrder) {
  const o = s.order, sumItems = total(s.cart);
  if (!canServe(s.cart.rest, o.mode, o.time, now, o.branch)) return question(s, now, say);
  const notes = [...(o.notes || [])];
  if (s.want.spicy === false) notes.push('без острого');
  for (const k of s.want.exclude || []) notes.push(EXCLUDE[k].ru);
  if (o.allergy) notes.push(`АЛЛЕРГИЯ, связаться с гостем: «${o.allergy}»`);
  if (o.callOperator) notes.push('гость просит оператора');
  const toDoor = o.mode === 'delivery';
  const id = onOrder({
    restaurant: s.cart.rest,
    items: full(s.cart).map(({ x, qty }) => ({ id: x.id, name: x.name, portion: x.portion, price: x.price, qty })),
    total: sumItems, mode: o.mode, zone: toDoor ? o.zone : null,
    address: toDoor ? o.address : restByName.get(s.cart.rest).branches[o.branch ?? 0].address,
    freeDelivery: toDoor && sumItems >= freeFrom(s), time: when(o.time, now, 'ru'), pay: PAY[o.pay][0], people: s.want.people ?? null, notes,
  });
  reset(s, { lastId: id });
  return say(`Готово! Заказ № ${id} передан оператору. Он подтвердит состав и итоговую цену. Приятного аппетита!`, `Дайын! № ${id} тапсырыс операторға жіберілді. Ол құрамы мен соңғы бағаны растайды. Ас болсын!`);
}

// ---------------------------------------------------------------- справка
function faq(p, say, s, now) {
  const r = [], a = p.ask, one = p.rest ?? s.cart?.rest;
  const each = (f) => (one ? [one] : restaurants.map((x) => x.name)).map((n) => `• ${n}: ${f(n)}`).join('\n');
  if (a.halal) r.push(say('В базе как халал отмечен только Friday (халал-фастфуд). Про остальные рестораны точно ответит оператор.', 'Базада тек Friday халал деп көрсетілген (халал фастфуд). Қалғандары туралы оператор нақты айтады.'));
  if (a.freeDelivery) r.push(say(`Доставка ${delivery.opens}–${delivery.closes} ежедневно. Бесплатно по городу от ${money(CITY)}, за город от ${money(SUBURB)}. Если сумма меньше, курьер от ${money(COURIER)}, точную цену назовёт оператор.`,
    `Жеткізу күн сайын ${delivery.opens}–${delivery.closes}. Қала ішінде ${moneyKk(CITY)}, қала сыртына ${moneyKk(SUBURB)} бастап тегін. Сома аз болса, курьер ${moneyKk(COURIER)}, нақты бағаны оператор айтады.`));
  if (a.hours) r.push(`${say('Часы работы:', 'Жұмыс уақыты:')}\n${each((n) => `${hoursText(n)}, ${servesNow(n, null, now) ? say('сейчас принимает заказы', 'қазір тапсырыс қабылдайды') : say('сейчас заказы не принимает', 'қазір тапсырыс қабылдамайды')}`)}`);
  if (a.address) r.push(`${say('Адреса:', 'Мекенжайлар:')}\n${each(where)}`);
  if (a.list && !p.exclude.length && !p.people && !p.kind && !p.cuisine && !p.dishes.length && !p.budget) r.push(`${say('В группе MK Family 8 ресторанов:', 'MK Family тобында 8 мейрамхана бар:')}\n${restaurants.map((x) => `• ${x.name}: ${about(x.name, say)}`).join('\n')}\n\n${say('Что хочется и на сколько человек?', 'Не қалайсыз және неше адамға?')}`);
  return join(r);
}
