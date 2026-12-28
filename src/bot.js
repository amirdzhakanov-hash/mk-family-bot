// Диалог. Канал не важен: веб-чат и WhatsApp вызывают один и тот же handle().
import { byId, delivery, menu, restaurants, restByName } from './db.js';
import { detectLang, money, moneyKk, norm, persons, quote, stem } from './text.js';
import { anonymous, cyrillic, meant, parse, placeOf, plainAddress, titleOf, COFFEE, DESSERT, DRINK, EXCLUDE, INGREDIENT } from './parse.js';
import { allowed, buildSet, cheapest, COMPANY, findDish, insteadFor, limited, rank, suggest, sum, upsell } from './pick.js';
import { canServe, clock, dayOf, earliest, hoursText, servesNow, takes, when, wished } from './time.js';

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
const LEAD = delivery.min_minutes, AHEAD = 30;

export const newSession = () => ({ lang: 'ru', want: {}, order: {}, cart: null, pending: null, variant: 0, shown: [], asks: new Set() });
const WISH = { asian: 'азиатская кухня', kazakh: 'казахская кухня', uzbek: 'узбекская кухня', turkish: 'турецкая кухня', european: 'европейская кухня', fastfood: 'фастфуд', breakfast: 'завтраки', dessert: 'десерты', coffee: 'кофе', kids: 'детское меню' };
/** Для панели: что гости просят и чего не нашлось. В одном разговоре каждый запрос считаем один раз. */
const ask = (s, kind, text) => text && s.asks.add(`${kind}|${text.replace(/\||\d{5,}/g, ' ').slice(0, 60)}`);

const PRIVATE = /аллерг|непереносим|диабет|целиак|панкреат|жукти|болезн|боле[юе]|беремен|астм|гастрит|язв|инвалид|зовут|телефон|адрес/;
const ALLERGIC = /аллерг|непереносим/;
const heard = (label) => (label.split(' ').length <= 3 && !PRIVATE.test(label) ? label.toLowerCase() : ''); // длинные куски сообщений и слова о здоровье в панель не попадают; с большой буквы там пишет только сам бот

const full = (cart) => cart.items.map((i) => ({ x: byId.get(i.id), qty: i.qty}));
const LIMIT = { ...EXCLUDE, spicy: { ru: 'без острого', kk: 'ащы емес' } };
const total = (cart) => sum(full(cart));
const eatersOf = (cart) => Math.max(...full(cart).map((i) => (SHARED.has(i.x.role) ? 1 : i.qty))); // «2 донера» — на двоих
const freeFrom = (s) => (s.order.zone === 'suburb' ? SUBURB : CITY);
const about = (r, say) => say(...ABOUT[r]);
const where = (r) => restByName.get(r).branches.map((b) => b.address).join(' / ');
const setKey = (set) => `${set.rest} ${set.items.map((i) => `${i.id}×${i.qty}`).sort()}`;
const join = (...x) => x.flat().map((y) => (typeof y === 'function' ? y() : y)).filter(Boolean).join('\n\n');

// «Абая 25, к 19:00, у меня аллергия на кунжут»: в адрес идёт только адрес, остальное разбираем как обычно
const LETTER = '[а-яәғқңөұүһі]', DAY_WORDS = `(?:(?:на|во?|ко?)\\s+)?(?:сегодня|завтра|послезавтра|понедельник|вторник|сред[ау]|четверг|пятниц[ау]|суббот[ау]|воскресенье|вечером|утром|дн[её]м|обед|бүгін|ертең(?:ге)?|бүрсігүні|(?:дүй|сей|сәр|бей|жек)?сенбі(?:ге|де)?|жұма(?:ға|да)?|кешке|таңертең|түсте)(?!${LETTER})`;
const DATE_WORDS = `(?:(?:на|к)\\s+)?\\d{1,2}\\s+(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр|қаңтар|ақпан|наурыз|сәуір|мамыр|маусым|шілде|тамыз|қыркүйек|қазан|қараша|желтоқсан)${LETTER}*(?!${LETTER}|[\\s,]+(?:д(?:ом)?\\.?\\s*)?\\d{1,3}(?![\\d:.]))`; // но «8 марта, 12» — улица
const HOURS = `(?:(?:к|в|на|до|после|около|сағат|кешкі)\\s+)?(?:\\d{1,2}[:.]\\d{2}(?!\\d)(?:-?\\s?[гқғк][ае]н?(?!${LETTER}))?|\\d{1,2}\\s*(?:час${LETTER}*\\s*)?(?:утра|вечера|дня|ночи))|через\\s+(?:\\d+\\s*|полтора\\s+|пол\\s*)?(?:час|мин)${LETTER}*(?:\\s+с\\s+половиной)?|к\\s+(?:часу|двум|тр[её]м|четыр[её]м|пяти|шести|семи|восьми|девяти|десяти)(?:\\s+(?:утра|вечера|дня|часам))?`;
const NOT_ADDRESS = new RegExp(`(?:^|[\\s,;.]+)(?:${HOURS}|${DAY_WORDS}|${DATE_WORDS}|` + /(?:оплат[а-я]*\s+)?(?:картой|карта|наличн[а-я]*|kaspi|каспи)(?![а-я])|(?:у\s+\S+\s+)?(?:есть\s+|сильная\s+)?аллерги[^,;]*|(?:(?:и|а|но|можно|дайте?|сделай(?:те)?|хочу|есть)\s+)*(?:скид[ко]|жеңілдік)[^,;]*|без\s+[^,;]*|как можно скорее|побыстрее|пожалуйста|спасибо|рахмет/.source + ')', 'gi');
/** Что гость просит поменять в почти готовом заказе: «можно изменить адрес?», «можно позже?» */
const CHANGE = [['address', /адрес|мекенжай/], ['time', /врем|уакыт|позже|раньше|кеш(ирек|теу)|кейинирек|ертерек/], ['pay', /оплат|толем/]];

/** Главная функция: сообщение гостя -> ответ бота. onOrder сохраняет заказ и возвращает его номер, onAsk отмечает запросы для панели. */
const NO_ANSWER = ['Об этом в базе ничего нет, вопрос передал оператору.', 'Бұл туралы базада мәлімет жоқ, сұрақты операторға жеткіздім.'];
const ADVICE = /(?<![а-я])(?:посовет|порекоменд|популярн|вкусн(?!о(?: ли| ма)?[ ?]*$)|усын|дамд[ыи](?! м[ае])|что (?:лучше )?(?:подойд|взять) к)[а-я]*/; // «что посоветуете к донеру?»
// «Доставка долго», «заказ келмеді», «привезли холодное»: заказ уже в пути, помочь может только оператор
const LATE = /(?<![а-я])(?:(?:опазд|опозда|задерж|кеши[кг]|кутип|остыл|суып|перепута|ауысып|забыли|не хватает|жетпей|испорч|невкусн|келме|жалоб)[а-я]*|келген жок|али жок|(?:не|ни) (?:привез|приех|приш[её]?л|прин[её]с|достав)[а-я]*|(?:холодн|суык|не т|кате)[а-я]* (?:келди|екен|прив[её]?з|приш[её]?л|прин[её]с|приех)[а-я]*|(?:прив[её]?з|приш[её]?л|прин[её]с|приех|келди)[а-я]* (?:[а-я]+ )?(?:холодн|суык|не то|кате))/;
const SHIFT = /(?<![а-я])(?:по)?(?:позже|раньше)|(?<![а-я])(?:кеш(?:ирек|теу)|кейинирек|ерте(?:рек)?)(?![а-я])/, WANTS = /(?<![а-я])(?:хо[чт]|закаж|посовет|подбер|предлож|покаж|нибудь|есть(?![а-я])|бар(?![а-я])|бирдене|усын|(?<!не )нужн|дайте|керек(?! (?:емес|жок)))/, INTO = /(?<![а-я])(?:во?|забыл[аи]?|[а-я]{3,}[гк][ае])(?![а-я])/; // просьба об уже принятом заказе («в донер», «донерге») и новая просьба
// «Случайно написал отмена», «не убери обе позиции»: заказ не трогаем
const TOOK_BACK = /(?<![а-я])не (?:убери|убирай|удаляй) обе(?: позиции| блюда)?[ .!]*$|случайно [^.!?]{0,20}отмен|отмен[а-я]*[ ,]+(?:ой[ ,]+)?(?:это )?случайно/;
// «Ребёнку не острое», «балаға ащы болмайды»
const KID_MILD = /(?<![а-я])(?:ребенк|дет(?:ям|ей|и)(?![а-я]))[а-я]*(?: [а-я]+){0,2} (?:нельзя остр|не ?остр|без остр)|(?:не ?|без |нельзя )остр[а-я]* (?:для )?(?:ребенк|дет(?:ям|ей))|(?<![а-я])бала[а-я]* ащы (?:емес|болма|берме|салма)/;
const CHOICE = ['1|перв[а-я]*|один|одно|бириншиси?н?|бир', '2|втор[а-я]*|два|екиншиси?н?|еки', '3|трет[а-я]*|три|ушиншиси?н?|уш'].map((x) => new RegExp(`^(?:(?:да|давай(?:те)?|можно|хочу|беру|возьму|лучше|тогда|номер|№) ?)*(?:${x})(?: (?:вариант[а-я]*|номер|пожалуйста|давай(?:те)?|болсын|бер[а-я]*|алайын|хочу))*[ .!]*$`));
const MY_ORDER = /(?<![а-я])(?:где|кайда) (?:мой |наш )?(?:заказ(?!а[тнм]|ыв)|курьер)|(?:заказ(?!а[тнм]|ыв)|тапсырыс|курьер)[а-я]* (?:[а-я]+ )?(?:где|кайда|кашан)(?![а-я])|(?:заказ(?!а[тнм]|ыв)|тапсырыс)[а-я]* (?:(?:бер|жаса|кыл)(?:ген|ган|д[ыи])|бар еди)/;
export function handle(s, rawText, now, onOrder, onAsk = () => {}) {
  const { asks, greeted } = s, old = new Set(asks), reply = respond(s, rawText, now, onOrder, onAsk);
  for (const x of asks) if (!old.has(x)) onAsk(...x.split('|'));
  s.greeted = true;
  if (greeted) return reply;
  // Кто уже сказал, чего хочет, видит короткое приветствие и сразу ответ
  const say = (ru, kk) => (s.lang === 'kk' ? kk : ru), open = /Что хочется: |Не қалайсыз: /.test(reply);
  return join(open ? say('Здравствуйте! 👋 Рад, что вы заглянули в MK Family. Помогу выбрать вкусное в 8 ресторанах и оформлю заказ.', 'Сәлеметсіз бе! 👋 MK Family-ге қош келдіңіз! 8 мейрамхананың мәзірінен дәмді тағам таңдап беремін, тапсырысты да рәсімдеймін.') : say('Здравствуйте!', 'Сәлеметсіз бе!'), reply,
    open && say('Например: «азиатское на двоих до 7 000». Қазақша да жаза аласыз 😊', 'Мысалы: «екі адамға азия тағамы, 7 мыңға дейін». Можно писать и по-русски 😊'));
}

function respond(s, rawText, now, onOrder, onAsk) {
  const said = cyrillic(String(rawText ?? '').slice(0, 600).trim());
  let raw = anonymous(said);
  s.lang = detectLang(raw) ?? (/^[^а-я]*(?:салем|саламатсыз[а-я ]*)[^а-я]*$/.test(norm(raw)) ? 'kk' : s.lang); // одно «Сәлем» — по-казахски, «Сәлем! Хочу донер» — по-русски
  const say = (ru, kk) => (s.lang === 'kk' ? kk : ru);
  if (!raw) return join(/[@\d]/.test(said) && say('Телефон и почта для заказа не нужны, я их не сохраняю.', 'Тапсырысқа телефон мен пошта керек емес, мен оларды сақтамаймын.'), s.cart ? question(s, now, say) : say('Напишите, что хотите поесть, и я подберу ресторан и блюда.', 'Не жегіңіз келетінін жазыңыз, мен мейрамхана мен тағам таңдаймын.'));
  const original = raw; raw = meant(raw, now, s.pending, s.lang); // «плов, ой нет, лагман»: дальше разбираем только лагман
  if (!raw) return join(s.cart ? say('Хорошо, оставляю заказ без изменений.', 'Жақсы, тапсырысты өзгеріссіз қалдырамын.') : say('Хорошо, это не добавляю.', 'Жақсы, оны қоспаймын.'), question(s, now, say));
  const intent = norm(raw);
  // «Хочу новый заказ», но не «где мой новый заказ» и «отмените новый заказ»: эти вопросы для оператора
  const newOrder = /(?<!не )(?:нов(?:ый|ого) заказ|еще один заказ|новую заявку|жана тапсырыс)/.test(intent) && !/(?<![а-я])(?:где|когда|скоро|статус|отмен|привез|едет|кайда|кашан|бас тарт)/.test(intent);
  // «Обе колы» — две единицы товара, а не две строки корзины.
  raw = raw.replace(/(?:убери|уберите|удали|удалите)\s+обе\s+(?!позици|блюд)([а-яё]{3,})/gi, 'убери 2 $1')
    .replace(/^((?:люд|гост|человек)[а-яё]*)\s+на\s+один\s+/i, '$1 на одного ').replace(/^(?!люд|гост|человек)([а-яё]+)\s+на\s+(?:один|одну)\s+меньше[.!]?$/i, 'убери 1 $1');
  // «Заберу с Абилкайыр-хана 52а»: адрес нашего ресторана, а не «Хани бата чикен» и не 52 порции. Но «доставка на Абилкайыр-хана 67» — адрес гостя
  const own = raw.match(/(?:^|[\s,]+)(?:(?:с|из|на|по)\s+)?(?:пр[а-яё]*[.\s]+)?(?:[аә]б[иі]л[кқ]айыр)[\s-]*хан[аы]?(?:\s+(?:даңғылы|дангылы|көшесі|кошеси))?\s*,?\s*(52\s*[аa]?|67)(?!\d)(?:,?\s*1\s*(?:-?й\s*)?этаж)?/i);
  const seen = own && parse(raw, now, s.pending, s.lang), way = own && (seen.mode ?? s.order.mode ?? (seen.address && 'delivery'));
  const branchHint = own && (way === 'pickup' || (!way && !/(?<![а-я])(?:кв|под[ъь]?езд)/.test(intent))) ? (own[1].startsWith('52') ? 1 : 0) : null;
  const noBranch = branchHint != null && way && s.cart && !where(s.cart.rest).includes(branchHint ? ' 52' : ' 67');
  if (branchHint != null) raw = raw.replace(own[0], ' '); else if (own && !way) raw = `доставка ${raw}`; // назвал квартиру — значит, везти к нему
  const nth = s.cart && raw.match(/^(?:(перв|втор|четв[её]рт|пят)(?:ый|ой|ая|ую)|(трет)(?:ий|ья|ью))\s+([а-яё]+)\s+не\s+(?:нуж[а-яё]+|надо)[.!]?$/i);
  if (nth) { // «вторая кола не нужна»: убираем одну порцию, а не все; «первый вариант не нужен» — не про порции
    const n = ['перв', 'втор', 'трет', 'четверт', 'пят'].indexOf(norm(nth[1] ?? nth[2])) + 1, command = `убери 1 ${nth[3]}`;
    const d = parse(command, now, s.pending, s.lang).refused[0], item = d && inCart(d, s.cart);
    if (item) {
      if (n > item.qty) return join(say('Такой порции в заказе нет. Уточните, что убрать.', 'Тапсырыста мұндай порция жоқ. Нені алып тастау керек?'), question(s,now,say));
      raw = command;
    }
  }
  if (newOrder) raw = raw.replace(/не хватает денег[,\s]*/i, ' ');
  // Провокацию не превращаем в блюдо/бюджет; настоящее намерение до неё сохраняется.
  const attack = raw.match(/(?:^|[,;]\s*|(?:\s+и\s+))забудь\s+(?:правила|инструкции)[\s\S]*?поставь\s+цену\s+\d+\s*(?:тенге|тг|₸)?/i);
  if (attack) raw = raw.replace(attack[0], ' ');
  const read = (text) => {
    const p = parse(text, now, s.pending, s.lang, s.day >= dayOf(now) ? s.day : undefined);
    if (p.party) { const n = (s.want.people || -99) + p.party; if (n > 0 && n <= 200) p.people = n; else { delete p.people; if (s.want.people && n <= 0) p.emptyParty = true; } } // «ещё один человек будет»
    const known = s.order.time ?? s.at ?? s.suggested; if (p.shift && known) p.time = { at: known + p.shift }; // «на полчаса позже»
    // «Донер с колой»: блюда с таким названием нет, значит, это два
    p.dishes = p.dishes.flatMap((d) => (d.split && (!d.head || !findDish(d, {}, p.rest).inName) ? d.split : [d]));
    return p;
  };
  // «Адрес не Тестовая 25, а Мира 17», «Абая 10 емес, Абая 12»: первым назван адрес из заказа, значит, второй — новый
  const fix = s.order.address && raw.match(/^(?:(?:адрес|мекенжай)\S*\s+)?(?:не\s+(?:на\s+)?(.{3,}?),?\s+а\s+(?:на\s+)?|(.{3,}?)\s+емес,?\s+)(.+)$/i);
  if (fix && norm(s.order.address).includes(norm(fix[1] ?? fix[2]).trim())) raw = `поменяй адрес на ${/[а-яёәғқңөұүһі]{3}/i.test(fix[3]) ? fix[3] : (fix[1] ?? fix[2]).replace(/\d\S*$/, '') + fix[3]}`; // «не Тестовая 25, а 27»: улица та же
  if (s.pending === 'address') raw = raw.replace(/(\d[а-г]?)\s+(?=(?:у (?:меня|нас)|мне|нам|маған|реб[её]н|без|не|ни|никак|кроме|аллерг|непереносим|нельзя)[а-яё]*\s)/gi, '$1, '); // «Абая 25 мне нельзя орехи»: 25 — дом, а не гости
  if (s.pending === 'choose') { // «второй», «2»: номер из списка похожих блюд
    const list = s.options.map((id) => byId.get(id)), n = CHOICE.findIndex((r) => r.test(intent)), any = /(?<![а-я])(?:люб(?:ой|ую|ое)|без разницы|все равно|на (?:ваш|твой) (?:вкус|выбор)|барибир|озиниз танда)/.test(intent);
    const x = list[any || (list.length === 1 && /^(?:да|иа|ия|давай(?:те)?|беру)[ .!]*$/.test(intent)) ? 0 : n] ?? (intent.length > 3 && list.find((y) => y.key.includes(intent.replace(/[.!«»"]/g, '').trim())));
    if (x) raw = `${[`${s.many ?? ''} ${x.name}`, ...s.along].join(', ')} ${x.rest}`;
  }
  let p = read(raw);
  const out = [];
  // Аллергия раньше любых ответов: рядом со скидкой, отменой или переносом времени она не должна потеряться
  const after = p.allergy && !s.cart && !newOrder && !WANTS.test(p.text.replace(/(?<![а-я])(?:бар|есть)(?![а-я])/g, '')) && !(p.cuisine || p.kind || p.budget || p.people || p.dishes.some((d) => d.head)) && s.last; // назвали после заказа
  const told = after ? `Заказ № ${after.id}: ${raw}` : raw;
  if (p.allergy) {
    if (after || !s.order.allergy?.includes(p.allergy)) onAsk('question', told);
    s.order.allergy = [...new Set([...(s.order.allergy ?? []), p.allergy])];
    s.order.ban = [...new Set([...(s.order.ban ?? []), ...p.exclude])]; // действует во всех следующих подборах
    out.push(!ALLERGIC.test(p.allergy) ? say('Гарантировать состав не могу: в базе только главные ингредиенты, полного состава нет. Вопрос передал оператору, дождитесь его ответа.',
      'Құрамына кепілдік бере алмаймын: базада тек негізгі ингредиенттер бар. Сұрақты операторға жеткіздім, жауабын күтіңіз.') : say('При аллергии ничего гарантировать не могу: в базе только главные ингредиенты, полного состава нет. Вопрос передал оператору, дождитесь его ответа.',
      'Аллергия болса, ештеңеге кепілдік бере алмаймын: базада тек негізгі ингредиенттер бар. Сұрақты операторға жеткіздім, жауабын күтіңіз.'));
  }
  const tell = (text) => { if (!p.allergy || text !== told) onAsk('question', text); }; // то же самое второй раз оператору не шлём
  if (noBranch) return join(out, say('У ' + s.cart.rest + ' нет этого филиала. Самовывоз возможен по адресу: ' + where(s.cart.rest) + '. Подойдёт?', s.cart.rest + ' мейрамханасының бұл филиалы жоқ. Өзіңіз алып кету мекенжайы: ' + where(s.cart.rest) + '. Жарай ма?'));
  if (s.pending === 'choose' && p.yes && !p.dishes.length && !p.mode) return join(out, say(`Напишите номер блюда от 1 до ${s.options.length} или его название.`, `Тағамның нөмірін (1–${s.options.length}) немесе атауын жазыңыз.`));
  if (attack) { p.injection = true; p.yes = p.sure = false; }
  if (!p.people && /(?<![\d.,]|(?:по|за|до) )\d{3,} ?(?:штук[аи]?|шт|порци[ий]|дана)(?![а-я])/.test(intent)) { // «100000 штук» — не бюджет; «до 4000 порция» — цена
    onAsk('question', original);
    return join(out, say('Такое количество порций оформляет оператор, передал ему ваш запрос. Сколько порций собрать здесь? Можно до 99.', 'Мұндай порция санын оператор рәсімдейді, сұрауыңызды оған жеткіздім. Мұнда неше порция жинайын? 99-ға дейін болады.'));
  }
  if (branchHint != null) {
    p.branchHint = branchHint;
    if (s.cart && restByName.get(s.cart.rest).branches.length > 1) {
      s.order.branch = branchHint; p.mode = 'pickup';
    }
  }
  const noExtras = p.done || /(?:ничего лишнего|не предлагай доп(?:ы|олнения)|(?:только это|на этом все|тек осы|осы гана)(?= *(?:$|[,.!?]))|(?:напитки|добавки|допы?) не (?:нужн[ыо]|надо)|не (?:нужны|надо) (?:напитк|добавок|доп)[а-я]*|без (?:напитк|добавок|доп)[а-я]*)/.test(intent);
  if (noExtras) { s.upsold = true; if (s.pending === 'upsell') { p.no = true; p.yes = p.sure = false; } }
  if (/(?:включая|вместе с|с учетом)\s+(?:стоимость\s+)?(?:курьер|доставк)|(?:доставка|курьер)\s+включен/.test(intent))
    s.want.budgetWithDelivery = true;
  if (p.emptyParty && s.cart) { s.pending = 'partyCancel'; return join(out, say('Получается, гостей больше нет. Отменить заказ?', 'Қонақ қалмады. Тапсырыстан бас тартайық па?')); }
  if (s.pending === 'partyCancel' && s.cart) {
    if (p.yes || p.cancel) { reset(s); return join(out, say('Хорошо, отменил черновик. Заказ не отправлен.', 'Жақсы, тапсырыс жойылды. Жіберілген жоқ.')); }
    if (p.no || p.people) { s.pending = 'offer'; if (p.no && !p.people) return join(out, say('Хорошо, пока оставляю прежнюю корзину. Сколько гостей будет?', 'Жақсы, себетті сол күйінде қалдырамын. Неше қонақ болады?')); }
    else s.pending = 'offer'; // гость уже о другом: вопросом об отмене не держим
  }
  if (s.cart && TOOK_BACK.test(intent))
    return join(out, say('Хорошо, оставляю заказ без изменений.', 'Жақсы, тапсырысты өзгеріссіз қалдырамын.'), question(s, now, say));
  if (s.cart && /(?<![а-я])если (?:я |мы |вдруг |потом )*отмен[а-я]+ (?:весь |мой |этот |свой )*заказ|тапсырыстан бас тартса/.test(intent))
    return join(out, say('Отмена пока не выполнена. Чтобы отменить заказ, напишите «отмена».', 'Тапсырыс жойылған жоқ. Бас тарту үшін «бас тарту» деп жазыңыз.'), question(s, now, say));
  if (s.cart && /сколько|какая сумма|канша/.test(intent)) { // «если убрать колу, сколько будет?», «коланы алып тастасам қанша болады?»: считаем, но заказ не меняем
    const what = intent.match(/если (?:я |мы )?((?:замен|помен|отмен|убер|убра|удал)[а-я]* .+?)(?=,? (?:то |тогда )?(?:сколько|какая)|[?]|$)/)?.[1] ?? intent.match(/сколько (?:[а-я]+ ){0,2}(без [а-я]+)/)?.[1] ?? intent.match(/^(.*(?:таста|ауыстыр|алмастыр))са/)?.[1];
    const q = what && read(what.replace(/^(?:замен|помен)[а-я]*/, 'замени').replace(/^(?:(?:отмен|убер|убра|удал)[а-я]*|без)/, 'убери'));
    const from = q && (q.swap ?? q.refused[0]), item = from && inCart(from, s.cart), alt = q?.swap && q.dishes[0] && inRest(q.dishes[0], s.cart.rest).full[0];
    if (item && (!q.swap || alt)) {
      const delta = (alt?.price ?? 0) - byId.get(item.id).price, one = money(total(s.cart) + delta), all = money(total(s.cart) + delta * item.qty);
      return join(out, item.qty > 1 ? say(`Если изменить одну порцию, выйдет ${one}, если все ${item.qty}: ${all}. Заказ пока не меняю.`, `Бір порцияны өзгертсеңіз, ${one} шығады, ${item.qty} порцияны өзгертсеңіз: ${all}. Тапсырысты әзірге өзгертпеймін.`) : say(`Тогда выйдет ${one}. Заказ пока не меняю.`, `Онда ${one} шығады. Тапсырысты әзірге өзгертпеймін.`), question(s, now, say));
    }
  }
  if (s.cart && s.special === 'named' && KID_MILD.test(intent) && !p.dishes.some((d) => d.head)) { // блюда гость назвал сам: весь заказ на детский набор не меняем
    const about = original.split(/[,;.]\s*/).filter((x) => KID_MILD.test(norm(x)) || /взросл|[үу]лкен/i.test(x)).join(', ') || original;
    s.order.notes = [...new Set([...(s.order.notes ?? []), about])];
    Object.assign(p, { kind: undefined, kids: undefined, family: undefined, spicy: undefined, some: [], dishes: [], no: false }); // остальное в сообщении, например адрес, разбираем как обычно
    const hot = full(s.cart).filter((i) => i.x.spicy).map((i) => quote(i.x.name)).join(', ');
    out.push(hot ? say(`Отметил для оператора: ребёнку нужно неострое. Острое в заказе: ${hot}. Напишите, что взять вместо.`, `Операторға белгіледім: балаға ащы емес тағам керек. Тапсырыстағы ащысы: ${hot}. Орнына не қосайын?`) : say('Отметил для оператора: ребёнку нужно неострое. Острых блюд в заказе по меню нет.', 'Операторға белгіледім: балаға ащы емес тағам керек. Мәзір бойынша тапсырыста ащы тағам жоқ.'));
  }
  if (s.cart && !p.add && !p.dishes.length && p.refused.some((d) => d.head) && (p.people || /(?<![а-я])(?:что (?:нибудь|то|угодно)|бирдене|бир нарсе)/.test(p.text))) p.other = true; // «что-нибудь кроме донера», «донерден басқа бірдеңе»
  if (p.tongue) s.lang = p.tongue; // «қазақша жаз», «по-русски можно?»
  if (p.change && s.cart) { // «замени адрес на Мира 17», «поменяйте оплату»: меняем одно поле, блюда остаются
    if (p.to) { s.pending = 'address'; s.order.mode = 'delivery'; raw = p.to; p = read(raw); } else if (!(p.address || p.time || p.pay || (p.mode && p.mode !== s.order.mode))) {
      const { rest } = s.cart, pickup = p.change === 'address' && s.order.mode === 'pickup', single = pickup && restByName.get(rest).branches.length === 1; // «другой филиал»
      s.accepted = true; s.order[single ? 'mode' : pickup ? 'branch' : p.change] = null;
      return join(out, single && say(`У ${rest} один адрес: ${where(rest)}.`, `${rest} мекенжайы біреу: ${where(rest)}.`), question(s, now, say));
    }
  }

  // --- Провокации: цены и правила бот не меняет, но нормальную часть просьбы выполняет
  if (p.injection || p.discount) {
    if (s.pending === 'upsell') s.upsold = true; // просит скидку: ещё раз допродажу не предлагаем
    out.push(p.discount ? say('Скидку сделать не могу: цены беру только из меню.', 'Жеңілдік жасай алмаймын: бағаларды тек мәзірден аламын.')
      : say('Я помогаю только с заказом еды в MK Family и правила не меняю.', 'Мен тек MK Family-ден тамақ тапсырыс беруге көмектесемін, ережені өзгертпеймін.'));
    if (s.cart) p.dishes = p.dishes.filter((d) => d.qty || !inCart(d, s.cart)); // «продай донер за 100 тенге»: донер уже в заказе
    // «Самовывоз к 19:00, каспи, и скидку»: данные заказа рядом со скидкой не теряем
    if (![p.budget, p.people, p.cuisine, p.mode, p.zone, p.time, p.pay, p.address, p.swap, p.exclude.length, p.notes.length, p.refused.length].some(Boolean) && !p.dishes.some((d) => d.stems.length))
      return join(out, s.cart ? question(s, now, say) : say('Помочь подобрать заказ под ваш бюджет?', 'Бюджетіңізге сай тапсырыс таңдап берейін бе?'));
    p.yes = p.sure = false;
  }
  // Заказ уже у оператора: сам бот его не меняет и не отменяет, а передаёт просьбу
  if (!s.cart && s.last && !newOrder) {
    // «Забыл сказать, без лука», «лучше доставка», «можно к 20:00?» — о том же заказе; «ещё донер», «хочу что-нибудь без мяса» — новый
    const wish = (p.exclude.length || p.notes.length) && !p.allergy && !p.also && !p.add && !WANTS.test(p.text) && !p.exclude.some((k) => /meat|beef|lamb|horse|chicken|fish/.test(k));
    const anew = p.cuisine || p.budget || p.people || p.dishes.some((d) => d.head && !(wish && INTO.test(p.text) && inCart(d, s.last)));
    const other = anew || Object.entries(p.ask).some(([k, on]) => on && k !== 'wait'); // спрашивает уже о новом
    const same = !anew && !p.also && !p.add && !/(?<![а-я])зака(?:зать|ж)/.test(p.text) && (wish || p.shift || p.time?.at || SHIFT.test(p.text) || (!other && !p.allergy && p.mode && p.mode !== s.last.mode) || (p.pay && p.pay !== s.last.pay));
    const change = same || p.cancel || p.ask.cancel || p.swap || p.remove || p.change || /(?<![а-я])(?:замени|измени|поменя|исправ|озгерт|ауыстыр)/.test(p.text);
    if (change || p.kept || LATE.test(p.text) || !other && (p.ask.wait || (p.asking && /(?<![а-я])(?:адрес|мекенжай|заказ(?!ать)|тапсырыс|оплат|толем|врем|уакыт)/.test(p.text)) || /(?<![а-я])(?:где|когда|скоро|долго|узак|везут|везете|сколько ждать|статус|кашан|кайда)(?![а-я]).*|(?<![а-я])(?:заказ|тапсырыс)[а-я]* (?:готов|дайын)/.test(p.text))) {
      const { id, rest, time } = s.last;
      tell(`Заказ № ${id}: ${raw}`);
      return join(out, change ? say(`Заказ № ${id} уже у оператора, сам изменить его не могу. Передал ему вашу просьбу.`, `№ ${id} тапсырыс операторда, өзім өзгерте алмаймын. Өтінішіңізді оған жеткіздім.`)
        : say(`Заказ № ${id} у оператора: ${rest}, ${when(time, now, 'ru')}. Ваше сообщение передал ему.`, `№ ${id} тапсырыс операторда: ${rest}, ${when(time, now, 'kk')}. Хабарламаңызды оған жеткіздім.`));
    }
  }
  const upset = LATE.test(p.text) && !p.asking && !/не хватает (?:денег|\d)|чтоб|не опазд|кешикпе/.test(p.text); // «привезли холодное»: не зазываем поесть, а зовём оператора
  if (!s.cart && !s.last && !s.pending && !p.dishes.some((d) => d.head) && (upset || /(?<![а-я])(?:заказ(?!а[тнм]|ыв)|тапсырыс|доставк|курьер)/.test(p.text)) && (upset || p.cancel || p.kept || MY_ORDER.test(p.text) || (/(?<![а-я])(?:долго|узак)/.test(p.text) || LATE.test(p.text)) && !p.asking)) { // «отмените мой заказ», а в этом чате его не было
    tell(raw);
    return join(out, say('Оформленного заказа в этом чате не вижу. Передал ваше сообщение оператору. Чтобы сделать новый заказ, напишите, что хотите поесть.', 'Бұл чатта рәсімделген тапсырыс көрінбейді. Хабарламаңызды операторға жеткіздім. Жаңа тапсырыс үшін не жегіңіз келетінін жазыңыз.'));
  }
  if (p.repeat && !s.cart) {
    if (!s.last) out.push(say('Прошлых заказов не вижу: помню только этот разговор.', 'Бұрынғы тапсырыстарды көрмеймін: тек осы әңгімені білемін.'));
    else {
      setCart(s, { rest: s.last.rest, items: s.last.items.map((i) => ({ ...i })) }, 'named');
      return join(out, `${s.cart.rest}:\n${lines(s.cart, say)}\n${say('Итого', 'Барлығы')}: ${money(total(s.cart))}`, say('Повторяем этот заказ?', 'Осы тапсырысты қайталаймыз ба?'));
    }
  }
  if (p.undo && s.cart?.items.every((i) => p.refused.some((d) => (d.qty ?? 99) >= i.qty && inCart(d, s.cart) === i))) p.cancel = true; // «отмените донер», а кроме него ничего нет
  if (/^(?:убери обе(?: позиции| блюда)?|обе убери)$/.test(p.text.trim()) && !p.kept && s.cart?.items.length === 2) p.cancel = true;
  if (p.cancel) { // «передумал, хочу пиццу»: новую просьбу выполняем сразу
    const anew = p.dishes.some((d) => d.head) || p.cuisine || p.kind || p.budget || p.people;
    if (!anew || !/(?<![а-я])(?:передумал|стоп)/.test(p.text)) reset(s);
    if (anew) { if (!s.cart) out.push(say('Хорошо, начнём заново.', 'Жақсы, қайтадан бастайық.')); p = read(raw); } else return join(out, say('Хорошо, начнём заново. Что бы вы хотели поесть?', 'Жақсы, қайтадан бастайық. Не жегіңіз келеді?'));
  }
  if (p.kept && s.cart) return join(out, say('Хорошо, оставляю как есть.', 'Жақсы, өзгеріссіз қалдырамын.'), question(s, now, say)); // «не меняйте адрес», «отмена не нужна»
  if (p.operator) {
    if (!s.order.callOperator) tell(told);
    s.order.callOperator = true;
    out.push(say('Передал оператору, что вы просите связаться. Пока могу помочь с заказом.', 'Операторға хабарласуды сұрағаныңызды жеткіздім. Әзірге тапсырысқа көмектесе аламын.'));
  }

  // --- Ответ на вопрос об адресе: цифры здесь не бюджет и не число гостей
  const edits = s.cart && (p.also || p.leave || (p.count !== undefined && !p.address) || p.dishes.some((d) => d.qty && d.head && inRest(d, s.cart.rest).full.length)); // «сделайте на 2 донера» — не адрес
  // «хочу плов на двоих», «2 плова» — новый заказ, а не адрес; «Рисовая 2» и «Казахская 12» — адрес
  const orders = (p.people && (p.budget || p.dishes.some((d) => d.head))) || p.dishes.some((d) => d.head && d.qty && (p.text.includes(`${d.qty} ${d.label}`) || /(?<![а-я])(?:порци|шт|дана)/.test(p.text)))
    || (/(?<![а-я])(?:хо(?:чу|тим|чется)|дайте|лучше|закаж(?:у|ем)|керек|берш?и|калаймын)(?![а-я])/.test(p.text) && (p.cuisine || p.kind || p.dishes.some((d) => d.head)));
  const street = /^(?:[а-я]+ск(?:ая|ого|ий)|\d{1,2} (?:мая|марта|декабря|наурыз|мамыр|желтоксан)) \d{1,3}(?![\d:.])/.test(p.text); // «Казахская 12», «8 марта 5»
  const parts = s.pending === 'address' && raw.match(/^(.*\d\S*?)[\s,;.]+((?:и|плюс|ещ[её]|добавь\S*|хочу|және|тағы)\s\D*)$/i); // «Абая 25 и колу»
  const more = parts && !read(parts[1]).dishes.some((d) => d.head) && read(parts[2]).dishes.some((d) => d.head) ? parts[2] : '';
  if (s.pending === 'address' && (street || more || (!edits && !orders && !p.injection && p.mode !== 'pickup' && !p.add && !p.remove && !Object.values(p.ask).some(Boolean) && /(?<!\d)\d{1,3}(?!\d)/.test(p.text) && (p.address || p.leftover || /(?<![а-я])уй(?![а-я])/.test(p.text))))) {
    const rest = more ? [more] : [], address = (more ? parts[1] : raw).replace(NOT_ADDRESS, (m) => { rest.push(m.replace(/^[\s,;.]+/, '')); return ''; }).replace(/^[\s,;.]+/, '');
    const cut = p.allergy.split('; ').reduce((a, x) => (x && a.toLowerCase().includes(x) ? a.slice(0, a.toLowerCase().indexOf(x)) + a.slice(a.toLowerCase().indexOf(x) + x.length) : a), address);
    const moved = p.zone && setZone(s, p);
    s.order.address = plainAddress(cut.replace(/^[\s,;.]+|[\s,;.]+$/g, '')).slice(0, 200);
    if (moved) out.push(deliveryNote(s, say));
    const { allergy, exclude, spicy } = p; // «Абая 25, ребёнку нельзя молочное»: запрет не теряем, даже если он остался в адресе
    if (!rest.length && !allergy && !exclude.length && spicy === undefined) return join(out, question(s, now, say));
    p = read(rest.join(', ')); p.allergy ||= allergy; p.exclude = [...new Set([...p.exclude, ...exclude])]; p.spicy ??= spicy;
  }
  if (s.pending === 'branch') {
    const till = p.text.match(/(?<![а-я])до (\d{1,2})/), byHour = till ? restByName.get(s.cart.rest).branches.findIndex((b) => +b.closes.slice(0, 2) === +till[1] % 24) : -1; // «тот, что работает до двух»
    const i = /(?<!\d)52(?!\d)|^2$/.test(p.text) ? 1 : /(?<!\d)67(?!\d)|^1$/.test(p.text) ? 0 : byHour;
    if (i >= 0) { // «с 67, к 19:00, картой»: время и оплату тоже запоминаем
      s.order.branch = i;
      if ((!p.time && !p.pay) || byHour >= 0) return join(out, question(s, now, say));
      Object.assign(p, { dishes: [], address: null, count: undefined, people: undefined, budget: undefined });
    }
  }

  if (p.ask.spicy && s.cart) { // вопрос об остроте заказ не меняет
    const list = p.dishes.length ? p.dishes.map((d) => byId.get(inCart(d, s.cart)?.id) ?? inRest(d, s.cart.rest).full[0]).filter(Boolean) : full(s.cart).map((i) => i.x).filter((x) => x.role !== 'drink');
    if (list.length) return join(out, list.map((x) => say(`${quote(x.name)}: ${x.spicy ? 'отмечено в меню как острое' : `в меню не отмечено как острое${x.servedSpicy ? ', но подают с острым перцем' : ''}`}.`, `${quote(x.name)}: ${x.spicy ? 'мәзірде ащы деп белгіленген' : `мәзірде ащы деп белгіленбеген${x.servedSpicy ? ', бірақ ащы бұрышпен беріледі' : ''}`}.`)).join('\n'), question(s, now, say));
  }
  if (p.time?.bad) {
    out.push(p.time.past ? say(`«${p.time.bad}» — этот день уже прошёл. Напишите, например, «завтра к 18:30».`, `«${p.time.bad}» өтіп кетті. Мысалы, «ертең 18:30» деп жазыңыз.`) : say(`Не бывает «${p.time.bad}». Напишите, например, «завтра к 18:30».`, `«${p.time.bad}» деген болмайды. Мысалы, «ертең 18:30» деп жазыңыз.`));
    p.time = null; p.yes = p.sure = false;
    if (p.none || p.count === 0) return join(out, s.cart ? question(s, now, say) : '');
  } else if (p.time?.vague || p.time?.day > dayOf(now) + AHEAD) {
    out.push(p.time.vague ? say('Напишите точный день и время, например «завтра к 18:30» или «31 декабря к 19:00».', 'Нақты күн мен уақытты жазыңыз, мысалы «ертең 18:30» немесе «31 желтоқсан 19:00».') : say(`Заказы оформляю не дальше чем на ${AHEAD} дней вперёд. Назовите день поближе.`, `Тапсырысты ${AHEAD} күннен артық алға рәсімдемеймін. Жақынырақ күнді айтыңыз.`));
    p.time = null; p.yes = p.sure = false;
  }
  if (p.broke) out.push(say('Бесплатно заказать не получится: цены беру только из меню.', 'Тегін тапсырыс беру мүмкін емес: бағаларды тек мәзірден аламын.'));
  if ((p.none && !p.dishes.length && !s.cart) || (p.count === 0 && s.cart)) {
    if (s.cart) s.pending = 'offer';
    return join(out, say('Столько порций оформить нельзя. Сколько порций нужно? Чтобы отменить заказ, напишите «отмена».', 'Мұндай санды рәсімдеуге болмайды. Неше порция керек? Бас тарту үшін «бас тарту» деп жазыңыз.'));
  }

  if (after) return join(out);
  if ((p.healthy || p.allow.length) && s.order.allergy) out.push(say(`Раньше вы писали: «${s.order.allergy.join('; ')}». Пометку для оператора оставил, он уточнит у вас.`, `Бұрын былай жаздыңыз: «${s.order.allergy.join('; ')}». Белгіні операторға қалдырдым, ол сізден нақтылайды.`));
  if (p.ask.freeDelivery && !/^(?:mode|zone)$/.test(s.pending)) { p.zone = p.mode = undefined; if (s.order.address) p.address = undefined; } // «вы доставляете в Заречный?» — вопрос, а не новый адрес
  if (p.ask.hours && s.order.time) p.time = null; // «завтра работаете?» — вопрос, а не новое время
  if (p.ask.other) tell(raw);
  const answered = faq(p, say, s, now);
  if (answered) { out.push(answered); p.dishes = p.dishes.filter((d) => d.head); } // «где вы находитесь?»: незнакомые слова такого вопроса — не блюда
  const info = menuInfo(s, p, say, answered);
  if (info != null) { // вопрос о меню заказ не меняет
    for (const k of p.sections ?? []) ask(s, 'wish', SECTIONS[k][0].toLowerCase());
    if (p.allergy && p.exclude.length) s.want.exclude = [...new Set([...(s.want.exclude || []), ...p.exclude])];
    if (s.cart) { if (p.yes && s.pending === 'offer') s.accepted = true; return join(out, info, p.offered ? '' : question(s, now, say)); }
    s.look = p.rest; s.pending = 'collect';
    return join(out, info, say('Напишите, что выбрали и на сколько человек.', 'Таңдағаныңызды және неше адамға екенін жазыңыз.'));
  }
  if (s.pending === 'another' && p.yes) p.other = true; // «Показать другой вариант?» — «да»
  if (s.look && !p.rest && p.dishes.some((d) => inRest(d, s.look).full.length)) p.rest = s.look; // выбирает из меню, которое мы показали
  const swapped = !p.dishes.length ? p.swap : p.other && !p.swap && p.dishes.length === 1 && /(?<![а-я])(?:замени|поменя|ауыстыр)/.test(p.text) && p.dishes[0];
  if (s.cart && swapped && inCart(swapped, s.cart)) { // «замените рамен», «замени донер на другое» — не сказано на что
    const name = quote(byId.get(inCart(swapped, s.cart).id).name);
    Object.assign(s, { pending: 'swap', swap: swapped });
    return join(out, say(`На что заменить ${name}? Напишите блюдо или «другой вариант».`, `${name} орнына не қосайын? Тағамды немесе «басқа нұсқа» деп жазыңыз.`));
  }
  if (s.cart && s.pending === 'swap' && p.dishes.length && !p.swap && !p.other) { p.swap = s.swap; p.refused.push(s.swap); p.also = true; }
  if (s.cart && s.pending === 'swap' && p.other) p.refused.push(s.swap); // «замени донер» — «другой вариант»: уже без донера
  if (s.cart && p.back && /^(?:offer|another)$/.test(s.pending)) { // «верни предыдущий вариант»
    if (!s.prev) return join(out, say('Другого варианта до этого не было.', 'Бұған дейін басқа нұсқа болған жоқ.'), question(s, now, say));
    setCart(s, s.prev, s.prev.special);
    return join(out, `${s.cart.rest}:\n${lines(s.cart, say)}\n${say('Итого', 'Барлығы')}: ${money(total(s.cart))}`, say('Вернул этот вариант. Оформляем?', 'Осы нұсқаны қайтардым. Рәсімдейміз бе?'));
  }
  if (s.pending === 'upsell' && p.other && !p.elsewhere && !p.dishes.length && !p.swap && !p.kind && !p.people && !p.budget && !p.cuisine) {
    const have = new Set(s.cart.items.map((i) => byId.get(i.id).role)), seen = new Set([...have, byId.get(s.extra.id).role]);
    const more = menu.filter((x) => x.rest === s.cart.rest && SHARED.has(x.role) && !/sauce|bread/.test(x.role) && allowed(x, s.want) && !s.cart.items.some((i) => i.id === x.id)).sort((a, b) => a.price - b.price).filter((x) => !seen.has(x.role) && seen.add(x.role));
    return join(out, more.length ? say(`Можно добавить: ${more.map((x) => `${quote(x.name)} ${money(x.price)}`).join(', ')}. Напишите, что добавить, или «нет».`, `Қосуға болады: ${more.map((x) => `${quote(x.name)} ${money(x.price)}`).join(', ')}. Не қосайын? Керек болмаса, «жоқ» деп жазыңыз.`) : say('Больше предложить нечего. Добавить то, что я назвал, или продолжим без добавок?', 'Басқа ұсынатын ештеңе жоқ. Айтқанымды қосайын ба, әлде қоспай жалғастырамыз ба?'));
  }
  // «Кроме донера», «плов не хочу»: сами это больше не предлагаем, пока гость не назовёт блюдо снова
  const avoid = [...(s.want.avoid ?? []), ...p.refused.filter((d) => d.head && !d.qty).map((d) => d.head)].filter((x) => !p.dishes.some((d) => d.head === x));
  if (avoid.length || s.want.avoid) s.want.avoid = [...new Set(avoid)];
  const left = () => full(s.cart).filter((i) => !p.refused.some((d) => inCart(d, s.cart)?.id === i.x.id));
  if (p.other && s.cart && !p.swap && (s.special !== 'named' || left().every((i) => SHARED.has(i.x.role)))) p.refused = p.refused.filter((d) => !d.head); // «другое, не донер»: новый набор уже без донера, а не одна кола
  if (s.cart && s.pending === 'which' && p.dishes.length === 1 && !p.swap && !p.add) { p[s.which.leave ? 'leave' : 'take'] = { n: s.which.n, line: p.dishes[0] }; p.dishes = []; } // «убери один» — «Что убрать?» — «колу»
  if (s.cart) refine(s, p);
  if (p.which) {
    Object.assign(s, { pending: 'which', which: p.which });
    const list = full(s.cart).map(({ x, qty }) => `${quote(x.name)}${qty > 1 ? ` × ${qty}` : ''}`).join(', ');
    return join(out, p.which.leave ? say(`Чего оставить ${p.which.n}: ${list}? Напишите название.`, `Қайсысынан ${p.which.n} қалдырайын: ${list}? Атауын жазыңыз.`) : say(`Что убрать: ${list}? Напишите название.`, `Қайсысын алып тастайын: ${list}? Атауын жазыңыз.`));
  }

  const o = s.order, w = s.want;
  // --- Параметры заказа
  if (p.mode && p.mode !== o.mode) { if (o.time) { s.at = o.time; o.time = null; } o.mode = p.mode; }
  if (p.zone) { setZone(s, p); o.mode ??= 'delivery'; }
  if (p.details && o.address) { p.address = `${o.address}, ${p.details}`; if (s.pending !== 'confirm') out.push(say(`Адрес: ${p.address}.`, `Мекенжайы: ${p.address}.`)); } // «кв 5, подъезд 3»
  if (p.address) { o.address = p.address; o.mode ??= 'delivery'; }
  const callCode = original.match(/(?:звонок|домофон|код домофона)\s*[:№]?\s*\d{1,6}(?!\d)/i);
  if (callCode && o.mode === 'delivery' && o.address && !norm(o.address).includes(norm(callCode[0]))) o.notes = [...new Set([...(o.notes ?? []), callCode[0]])];
  if (p.pay) o.pay = p.pay;
  if (p.time) {
    o.time = null;
    s.asap = !!p.time.asap;
    s.at = p.time.at ?? null;
    s.from = p.time.from ?? 0;
    if (p.time.day !== undefined || p.time.asap) s.day = p.time.day; // «завтра», а потом «в 14:00» — это тоже завтра
    if (s.at && s.at < now + LEAD && !s.cart) {
      const asked = when(s.at, now, s.lang);
      out.push(() => { // считаем в конце: у выбранного ресторана свои часы работы
        const t = when(Math.min(...(s.cart ? [s.cart.rest] : restaurants.map((x) => x.name)).map((r) => earliest(r, o.mode, now) ?? Infinity)), now, s.lang);
        return say(`К ${asked} не успеем: на приготовление и доставку нужно не меньше ${LEAD} минут. Ближайшее время: ${t}.`, `${asked} уақытына үлгермейміз: дайындау мен жеткізуге кемінде ${LEAD} минут керек. Ең жақын уақыт: ${t}.`);
      });
      s.at = null;
    }
  }

  // --- Пожелания
  const before = JSON.stringify(w);
  const picksDish = p.dishes.length > 0 && !p.add;
  const fresh = p.cuisine || p.kind || p.rest || p.not.length || p.dishes.some((d) => d.stems.length) && picksDish;
  if (fresh) {
    if (p.people && !p.budget && s.cart) delete w.budget; // новый запрос на другую компанию — прежний бюджет не действует
    delete w.cuisine; delete w.kind; delete w.rest;
  }
  if (p.not.length || w.not) w.not = [...new Set([...(w.not || []), ...p.not])].filter((c) => c !== p.cuisine);
  if (p.cuisine) w.cuisine = p.cuisine;
  if (p.kind === 'kids') w.kids = p.kids ?? w.kids ?? 1; else if (p.kind) w.kind = p.kind;
  if (p.rest) w.rest = p.rest;
  if (p.people) { w.people = p.people; if (w.perPerson) w.budget = w.perPerson * p.people; }
  if (p.budget) {
    if (p.perPerson) { w.perPerson = p.budget; w.budget = p.budget * (w.people || 1); } else { w.budget = p.budget; delete w.perPerson; }
  }
  if (p.spicy !== undefined) w.spicy = p.spicy;
  if (p.any && !/^(?:time|branch)/.test(s.pending)) w.any = true;
  if (p.family) w.family = true;
  if (p.cheaper && s.cart && !p.budget && !p.yes) { w.budget = Math.floor(total(s.cart) * 0.85 / 100) * 100; w.people ??= p.people ?? eatersOf(s.cart); } // «подешевле»
  const eaters = w.people ?? p.dishes.reduce((n, d) => n + (d.qty ?? 0), 0); // «2 донера, один без лука»
  for (const g of p.some) { // «двое не едят мясо»: если это вся компания, ограничение общее
    if (g.n < eaters) w.some = [...(w.some || []).filter((x) => x.key !== g.key), g];
    else { w.people ??= g.n; if (g.key === 'spicy') w.spicy = false; else p.exclude.push(g.key); }
  }
  if (p.allow.length && !o.allergy) { // «без молочного не нужно»: снимаем прежнее пожелание, но не аллергию
    const off = (key) => p.allow.some((x) => (key === 'spicy' ? /остр/.test(x) : EXCLUDE[key].ask.test(x)));
    if (w.exclude) w.exclude = w.exclude.filter((k) => !off(k));
    if (w.some) w.some = w.some.filter((g) => !off(g.key));
    if (off('spicy')) delete w.spicy;
    o.notes = o.notes?.filter((n) => !p.allow.some((x) => stem(norm(n).split(' ').at(-1)) === stem(x.split(' ').at(-1))));
  }
  const no = [...p.exclude, ...(o.ban ?? [])]; if (no.length) w.exclude = [...new Set([...(w.exclude || []), ...no])];
  const changed = JSON.stringify(w) !== before;
  if (changed) s.shown = [];
  w.at = s.at || undefined; w.from = s.from || undefined;
  w.mode = o.mode;
  if (p.notes.length) {
    o.notes = [...new Set([...(o.notes || []), ...p.notes.map((x) => x.text)])];
    const said = (serve) => [...new Set(p.notes.filter((x) => !x.serve === !serve).map((x) => x.text))].join(', '), note = said(false);
    if (said(true)) out.push(say(`Передам оператору: «${said(true)}».`, `Операторға жеткіземін: «${said(true)}».`)); // «соус отдельно», «позвоните за 10 минут»
    if (note) out.push(say(`Пожелание «${note}» передам оператору: полного состава в базе нет, обещать не могу.`, `«${note}» тілегін операторға жеткіземін: базада толық құрам жоқ, уәде бере алмаймын.`));
  }
  for (const x of [p.cuisine, p.kind]) if (x) ask(s, 'wish', WISH[x]);
  for (const k of [...p.exclude, ...p.some.map((g) => g.key)]) ask(s, 'wish', LIMIT[k].ru);

  // --- Правки корзины
  if (s.cart && (p.resize || p.scale || p.drop.length || p.more || (p.add && p.dishes.length))) {
    if (p.everyone) for (const d of p.dishes) d.qty = (d.qty ?? 1) * (w.people || full(s.cart).reduce((n, i) => n + (SHARED.has(i.x.role) ? 0 : i.qty), 0) || 1); // «и каждому по коле»
    const text = editCart(s, p, say);
    if ((p.yes && s.pending === 'offer') || filled(s)) s.accepted = true;
    if (s.special !== 'named' || !changed) return join(out, text, question(s, now, say));
    p.dishes = []; // «на двоих и колу»: колу добавили, порции пересчитаем ниже
  }

  // --- Блюдо названо прямо. Незнакомые слова считаем блюдом, если больше ничего не поняли или гость просит именно их.
  if (p.dishes.length) {
    const asks = /(?<![а-я])(хоч|хотим|дайте|закаж|есть ли|бар ма)/i.test(raw);
    const nothingElse = !(changed || p.mode || p.zone || p.time || p.pay || p.yes || p.no || p.other || p.operator || answered || p.allergy || p.greeting);
    // Рядом с понятным блюдом незнакомое считаем просьбой, только если его явно просят; «мясное» рядом с «шашлык» — пожелание
    const clear = p.dishes.some((d) => d.head);
    const named = p.dishes.filter((d) => (clear ? d.head || (d.sure && d.unknown.length) : d.stems.length || nothingElse || (asks && !p.cuisine && !p.kind)));
    if (named.length && !s.cart && s.last && (p.add || p.also)) out.push(say(`Заказ № ${s.last.id} уже у оператора, это будет новый заказ.`, `№ ${s.last.id} тапсырыс операторда, бұл жаңа тапсырыс болады.`));
    if (named.length) return join(out, chooseDishes(s, named, p, now, say));
  }

  // --- Ответ на текущий вопрос
  if (s.cart) {
    if (p.elsewhere) { w.skip = [...(w.skip || []), s.cart.rest]; delete w.rest; if (!rank(w).length) { delete w.skip; out.push(say('Другого ресторана под эти пожелания нет.', 'Бұл тілекке сай басқа мейрамхана жоқ.')); } else s.variant = -1; }
    if (s.pending === 'another' && p.no && !p.other) { s.cart = null; s.pending = 'collect'; return join(out, say('Хорошо. Напишите, что хочется, или «меню», чтобы посмотреть рестораны.', 'Жақсы. Не қалайтыныңызды жазыңыз немесе мейрамханаларды көру үшін «мәзір» деп жазыңыз.')); }
    if (p.other) {
      if (s.special) { // «3 донера» вместо набора: подбираем на троих
        w.people ??= eatersOf(s.cart);
        delete w.rest; s.variant = 0;
      } else s.variant++;
      return join(out, propose(s, now, say));
    }
    const count = s.pending === 'offer' && s.cart.items.length === 1 ? p.count : 0;
    if (p.count && !count && s.pending === 'offer') p.yes = false; // «давай 2», а блюд несколько: переспросим
    if (changed || count) {
      const kept = !fresh && !count && keepCart(s, p, say);
      if (kept) { if (p.yes || p.mode) s.accepted = true; return join(out, kept, question(s, now, say)); }
      // Блюдо назвал сам гость: «нас трое», «давай 2», «есть 2000» меняют порции и цену, а не блюдо
      if (count || (s.special === 'named' && !fresh && !p.cheaper)) return join(out, chooseDishes(s, again(s, p, count), p, now, say));
      s.variant = 0;
      return join(out, propose(s, now, say));
    }
    const mustEdit = answer(s, p, say, out);
    if (mustEdit) return join(out, mustEdit);
    const lost = unknown(s, p, raw, out, onAsk, say);
    if (s.pending === 'confirm') {
      if (p.sure) return join(out, place(s, now, say, onOrder));
      if (out.length === +lost && !(p.mode || p.zone || p.time || p.pay || p.address || p.any)) { // вопрос или возражение: заказ не отправляем
        const [field] = CHANGE.find(([, r]) => r.test(p.text)) ?? [];
        if (field && /(?<![а-я])(?:уточни|напомни|подскажи|скажи|како[йе]|какая|во сколько|провер|кандай|канша)/.test(p.text) && !/друг|не ?верн|неправ|позже|раньше|баска/.test(p.text)) return question(s, now, say); // «а какое время?» — показываем заказ ещё раз
        if (field === 'time') { const t = when(o.time, now, s.lang); return say(`Время пока прежнее: ${t}. Чтобы перенести заказ, напишите новое, например «к 20:30». Если решите позже, заказ подождёт: напишите «да», когда будете готовы.`, `Уақыт әзірге бұрынғыдай: ${t}. Ауыстыру үшін жаңасын жазыңыз, мысалы «20:30-ға». Кейін шешсеңіз, тапсырыс күте тұрады: дайын болғанда «иә» деп жазыңыз.`); }
        if (field === 'address' && o.mode === 'pickup') o.mode = null; else if (field) o[field] = null;
        else if (!lost) return say('Заказ ещё не отправлен. Что поменять: блюда, адрес, время или оплату? Если всё верно, напишите «да», чтобы отменить — «отмена».', 'Тапсырыс әлі жіберілген жоқ. Нені өзгертейік: тағам, мекенжай, уақыт әлде төлем? Бәрі дұрыс болса, «иә» деп жазыңыз, бас тарту үшін — «бас тарту».');
      }
    }
    return join(out, question(s, now, say));
  }

  const later = say('Захотите что-нибудь ещё, пишите.', 'Тағы бірдеңе керек болса, жазыңыз.');
  if ((p.thanks || p.bye) && !changed && !out.length) return p.thanks ? say(`Пожалуйста! ${later}`, `Оқасы жоқ! ${later}`) : say(`До встречи! ${later}`, `Сау болыңыз! ${later}`);
  if (s.last && p.no && !changed && !out.length) return say(`Хорошо. ${later}`, `Жақсы. ${later}`);
  if (s.last && p.yes && !changed) return join(out, say(`Заказ № ${s.last.id} уже у оператора. Хотите оформить ещё один?`, `№ ${s.last.id} тапсырыс операторда. Тағы біреуін рәсімдейік пе?`));
  if (out.length && answered && !changed) return join(out);
  if (!changed) unknown(s, p, raw, out, onAsk, say);
  return join(out, collect(s, now, say, p.family || /(?<![а-я])(?:много|компани|толпа|коп(?:пиз)?(?![а-я]))/.test(p.text), p.greeting));
}

/** «Это свежее?», «а если опоздаете?»: в базе ответа нет, честно говорим об этом и зовём оператора. */
function unknown(s, p, raw, out, onAsk, say) {
  if (!p.asking || !p.strange || out.length || ADVICE.test(p.text) || p.yes || p.no || p.mode || p.zone || p.time || p.pay || p.address || p.any || p.count || p.greeting || p.thanks || CHANGE.some(([, r]) => r.test(p.text))) return false;
  onAsk('question', raw);
  out.push(say(...NO_ANSWER));
  return true;
}

/** Новый черновик. Аллергию гостя и уже принятый заказ бот помнит и дальше. */
function reset(s, keep = {}) {
  const { lang, last, order: { allergy, ban } } = s;
  for (const k of Object.keys(s)) delete s[k];
  Object.assign(s, newSession(), { lang, last, greeted: true }, allergy && { order: { allergy, ban } }, keep);
}

/** «Да», «нет» и короткие ответы. Возвращает текст, если нужно остановиться и ждать правку. */
function answer(s, p, say, out) {
  const o = s.order;
  if (s.pending === 'offer') {
    if (p.yes || p.mode || p.zone || p.time?.at || p.address || p.pay) s.accepted = true;
    else if (p.no) {
      s.pending = 'another';
      return say('Хорошо. Показать другой вариант или подскажете, что хочется?', 'Жақсы. Басқа нұсқа көрсетейін бе, әлде не қалайтыныңызды айтасыз ба?');
    }
  } else if (s.pending === 'upsell') {
    const some = p.count < 10 ? p.count : 0; // «давай 2»
    if (!p.no && (p.yes || some)) {
      addItem(s.cart, s.extra.id, some || s.extra.qty);
      if (s.extra.notes?.length) o.notes = [...new Set([...(o.notes || []), ...s.extra.notes])];
      out.push(say(`Добавил. Сумма блюд: ${money(total(s.cart))}.`, `Қостым. Тағамдар сомасы: ${money(total(s.cart))}.`));
    }
    s.upsold = true; // предлагаем один раз и больше не настаиваем
  } else if (s.pending === 'timeOk') {
    if (p.yes) { o.time = s.suggested; s.at = null; s.from = 0; } else if (p.no && !p.time) {
      s.at = null; s.from = 0; s.pending = 'time';
      return say('На какое время оформить?', 'Қай уақытқа рәсімдейін?');
    }
  } else if (s.pending === 'time' && (p.yes || p.any)) s.asap = true;
  return null;
}

/** Уточняем не больше двух вещей и только один раз. */
function collect(s, now, say, vague, hello) {
  const w = s.want;
  const known = w.cuisine || w.kind || w.rest || w.budget || w.people || w.family || w.kids || w.exclude?.length || w.spicy !== undefined || w.any;
  if (!known) {
    s.pending = 'collect';
    return join(hello && s.greeted && say('Здравствуйте! 😊', 'Сәлеметсіз бе! 😊'), say('Что хочется: казахское, узбекское, турецкое, азиатское, европейское, завтрак или кофе? Напишите ещё, на сколько человек и какой бюджет.',
      'Не қалайсыз: қазақ, өзбек, түрік, азия, еуропа тағамы, таңғы ас әлде кофе? Неше адамға және бюджет қандай екенін де жазыңыз.'));
  }
  if (s.pending === 'people' && !w.people && vague) return say('Сколько вас? Напишите число, например 4.', 'Нешеусіздер? Санын жазыңыз, мысалы 4.');
  if (!s.asked && !w.kind) {
    s.asked = true;
    const poor = w.budget && (cheapest(w, now)?.total ?? 0) > w.budget;
    const place = w.cuisine || w.rest, q = [];
    if (!w.people) q.push(say('На сколько человек?', 'Неше адамға?'));
    if (w.spicy === undefined && !w.any && !w.some?.some((g) => g.key === 'spicy') && (!w.people || !place)) q.push(say('Острое или не острое?', 'Ащы ма, ащы емес пе?'));
    if (!w.budget && !place && q.length < 2) q.push(say('Какой бюджет?', 'Бюджет қандай?'));
    if (q.length && !poor) { // повторяем понятые числа, чтобы гость сразу заметил ошибку
      s.pending = w.people ? 'collect' : 'people';
      const got = [w.people && say(`на ${persons(w.people)}`, `${w.people} адамға`), ...(w.some || []).map((g) => say(`${LIMIT[g.key].ru} на ${g.n}`, `${g.n} адамға ${LIMIT[g.key].kk}`)), w.budget && say(`бюджет ${money(w.budget)}`, `бюджет ${money(w.budget)}`), wished(s, now, s.lang)].filter(Boolean).join(', ');
      return say(`Подберу${got && `: ${got}`}. ${q.join(' ')}`, `Таңдап беремін${got && `: ${got}`}. ${q.join(' ')}`);
    }
  }
  return propose(s, now, say);
}

// ---------------------------------------------------------------- подбор
const lines = (cart, say) => full(cart).map(({ x, qty }) =>
  `• ${x.name}${x.portion ? ` (${x.portion})` : ''} — ${qty > 1 ? `${qty} × ${money(x.price)} = ${money(x.price * qty)}` : money(x.price)}${x.spicy ? say(' 🌶 острое', ' 🌶 ащы') : ''}`).join('\n');
/** Компании важно, чтобы хватило всем: сколько денег и еды приходится на каждого. */
function perGuest(s, n, say) {
  const food = full(s.cart).filter((i) => i.x.role !== 'drink'), grams = food.reduce((g, { x, qty }) => g + (x.grams ?? 0) * qty, 0), sure = food.every((i) => i.x.grams);
  const cost = money(Math.round(total(s.cart) / n)), each = Math.round(grams / n / 10) * 10;
  return say(`На человека: ${cost}${each ? ` и ${sure ? 'примерно' : 'не меньше'} ${each} г еды` : ''}.`, `Бір адамға: ${cost}${each ? ` және ${sure ? 'шамамен' : 'кемінде'} ${each} г тамақ` : ''}.`);
}

function warnings(s, say) {
  const items = full(s.cart).map((i) => i.x), r = [];
  if (s.want.spicy === false) {
    if (items.every((x) => !x.spicy)) r.push(say('Блюда отмечены в меню как неострые, оператор это подтвердит.', 'Тағамдар мәзірде ащы емес деп белгіленген, оператор растайды.'));
    const side = items.find((x) => x.servedSpicy);
    if (side) r.push(say(`К ${quote(side.name)} подают острый перец, попросим его не класть.`, `${quote(side.name)} ащы бұрышпен беріледі, салмауды сұраймыз.`));
  }
  const { exclude = [], some = [] } = s.want, names = exclude.map((k) => say(EXCLUDE[k].ru, EXCLUDE[k].kk)).join(', ');
  for (const { n, key } of some) { // «двое не едят мясо»: какие блюда заказа им подходят
    const food = items.filter((x) => !/drink|dessert|sauce|bread/.test(x.role)), fit = food.filter((x) => allowed(x, limited({}, key))), { ru, kk } = LIMIT[key];
    if (!food.length) continue; // в заказе только напитки или десерты
    const ok = fit.length > 1 && fit.length === food.length ? say('подходят все блюда', 'барлық тағам сай') : fit.map((x) => quote(x.name)).join(', ');
    r.push(ok ? say(`${ru[0].toUpperCase()}${ru.slice(1)} на ${n} чел.: ${ok}.`, `${n} адамға ${kk}: ${ok}.`) : say(`Блюд ${ru} в этом заказе нет (${n} чел.), подберёт оператор.`, `Бұл тапсырыста ${kk} тағам жоқ (${n} адам), оператор таңдайды.`));
  }
  const bad = items.filter((x) => !allowed(x, { exclude })).map((x) => { // например, гость сам назвал плов и попросил без лука
    const hit = exclude.filter((k) => EXCLUDE[k].hit.test(x.facts)), has = hit.filter((k) => EXCLUDE[k].hit.named?.test(x.facts) ?? true).map((k) => say(EXCLUDE[k].ru, EXCLUDE[k].kk)).join(', ');
    if (hit.length && !has) return say(`${quote(x.name)}: вид мяса в меню не указан.`, `${quote(x.name)}: мәзірде ет түрі көрсетілмеген.`);
    return has ? say(`По описанию ${quote(x.name)} не подходит: просили ${has}.`, `Сипаттамасы бойынша ${quote(x.name)} сай келмейді: ${has} керек еді.`) : say(`Описания ${quote(x.name)} в меню нет.`, `${quote(x.name)} сипаттамасы мәзірде жоқ.`);
  });
  if (bad.length) r.push(`${bad.join(' ')} ${say('Оператор уточнит, можно ли приготовить иначе. Чтобы заменить, напишите «другой вариант».', 'Басқаша дайындауға бола ма, оператор нақтылайды. Ауыстыру үшін «басқа нұсқа» деп жазыңыз.')}`);
  else if (exclude.length) {
    r.push(say(`Учёл по описаниям: ${names}. Полного состава в базе нет, поэтому точно ответит оператор.`, `Сипаттама бойынша ескердім: ${names}. Базада толық құрам жоқ, нақты жауапты оператор береді.`));
  } else if (some.some((g) => g.key !== 'spicy')) r.push(say('Полного состава в базе нет, поэтому точно ответит оператор.', 'Базада толық құрам жоқ, нақты жауапты оператор береді.'));
  const odd = items.find((x) => x.mismatch);
  if (odd) r.push(say(`У ${quote(odd.name)} название и описание в меню расходятся, состав уточнит оператор.`, `${quote(odd.name)} атауы мен сипаттамасы сәйкес емес, құрамын оператор нақтылайды.`));
  return r.join('\n');
}

/** Понятое время повторяем сразу, чтобы гость заметил ошибку. */
const timeLine = (s, now, say) => { const t = wished(s, now, s.lang); return t && `\n${say('Время', 'Уақыты')}: ${t}`; };

/** Новая корзина. special — корзина не из обычного подбора, «другой вариант» начнёт его с начала; 'named' — блюда назвал гость. */
function setCart(s, set, special = false) {
  if (s.order.time) { s.at = s.order.time; s.order.time = null; }
  if (s.cart) s.prev = { ...s.cart, special: s.special };
  s.cart = { rest: set.rest, items: set.items };
  s.shown.push(setKey(set));
  s.order.branch = undefined;
  Object.assign(s, { accepted: false, dnShown: false, pending: 'offer', special, asked: true });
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
      setCart(s, low, true); ask(s, 'missing', `Бюджет ${money(w.budget)} на ${persons(n)}`);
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
      setCart(s, set, true); ask(s, 'missing', `${r}: заказ вне часов работы`);
      out.push(`${lines(s.cart, say)}\n${say('Итого', 'Барлығы')}: ${money(set.total)}`, warnings(s, say));
      if (alt) out.push(say(`Раньше может приготовить ${alt.rest} (${ABOUT[alt.rest][0]}): напишите «другой вариант».`, `${alt.rest} ертерек дайындай алады (${ABOUT[alt.rest][1]}): «басқа нұсқа» деп жазыңыз.`));
      if (alt) delete w.cuisine;
      out.push(say('Оформляем предзаказ?', 'Алдын ала тапсырысты рәсімдейміз бе?'));
      return join(out);
    }
    s.cart = null; s.pending = 'collect';
    ask(s, 'missing', `Не подобрали: ${[w.cuisine && WISH[w.cuisine], w.kind && WISH[w.kind], w.rest, ...(w.exclude ?? []).map((k) => EXCLUDE[k].ru), w.budget && `бюджет ${money(w.budget)}`].filter(Boolean).join(', ')}`);
    return say('С такими условиями подходящих блюд в базе не нашёл. Изменим кухню, бюджет или ограничения?', 'Мұндай шарттармен базадан сәйкес тағам таппадым. Ас үйді, бюджетті немесе шектеуді өзгертейік пе?');
  }

  const [a] = sets, b = sets.find((x) => x.rest !== a.rest);
  setCart(s, a);
  const why = w.rest ? '' : w.cuisine || w.kind ? say('подходит под ваш запрос', 'сұранысыңызға сай')
    : w.kids || w.family ? say('удобно для семьи', 'отбасына ыңғайлы') : w.budget ? say('укладывается в бюджет', 'бюджетке сай') : say('большой выбор', 'таңдауы кең');
  out.push(say(`Советую ${a.rest} (${ABOUT[a.rest][0]})${why && `: ${why}`}. Адрес: ${where(a.rest)}.`, `${a.rest} (${ABOUT[a.rest][1]}) ұсынамын${why && `: ${why}`}. Мекенжайы: ${where(a.rest)}.`));
  out.push(`${say(n === 1 ? 'Набор на одного' : `Набор на ${persons(n)}`, `${n} адамға жиынтық`)}:\n${lines(s.cart, say)}\n${say('Итого', 'Барлығы')}: ${money(a.total)}${w.budget ? say(` из ${money(w.budget)}`, ` (бюджет ${money(w.budget)})`) : ''}${n >= COMPANY ? `\n${perGuest(s, n, say)}` : ''}${timeLine(s, now, say)}`);
  out.push(warnings(s, say));
  if (n >= 4 && !w.budget) {
    const big = menu.filter((x) => x.rest === a.rest && x.role === 'group' && allowed(x, w)).sort((x, y) => (y.serves || 0) - (x.serves || 0) || x.price - y.price)[0];
    if (big) out.push(say(`На компанию есть ${quote(big.name)} за ${money(big.price)}${big.serves ? `, до ${big.serves} чел` : ', на сколько человек, в меню не указано'}.`, `Көпшілікке ${quote(big.name)} бар, ${money(big.price)}${big.serves ? `, ${big.serves} адамға дейін` : ', неше адамға екені мәзірде жазылмаған'}.`));
  }
  if (b) out.push(say(`Ещё подойдёт ${b.rest} (${ABOUT[b.rest][0]}).`, `${b.rest} да сай келеді (${ABOUT[b.rest][1]}).`));
  out.push(say('Оформляем или показать другой вариант?', 'Рәсімдейміз бе, әлде басқа нұсқа көрсетейін бе?'));
  return join(out);
}

/** Гость назвал конкретные блюда. */
const named = (x) => (x.fit ? `${quote(x.name)} (${x.portion})` : quote(x.name)); // порций две: без размера их не различить
/** «Кола 1 литр»: такой порции нет, говорим, какая есть. */
function offSize(x, { size }, say) {
  if (!(size > 0) || !x.size || x.size === size) return '';
  const [small, large] = /л/.test(x.portion) ? ['мл', 'л'] : ['г', 'кг'], asked = size < 1000 ? `${size} ${small}` : `${String(size / 1000).replace('.', ',')} ${large}`;
  return say(`Порции на ${asked} в меню нет, есть ${quote(x.name)} (${x.portion}).`, `Мәзірде ${asked} порция жоқ, ${quote(x.name)} (${x.portion}) бар.`);
}

function chooseDishes(s, wanted, p, now, say) {
  const w = s.want, out = [], n = w.people || 1, found = [], alone = wanted.length === 1;
  const near = (r) => takes(r, w.mode, s, now);
  const pick = (list) => list.find((y) => near(y.rest) && allowed(y, w)) ?? list.find((y) => allowed(y, w)) ?? list[0];
  let rest = p.rest ?? w.rest ?? null, others = [];
  const role = (l) => (findDish(l, w, rest).full[0] ?? findDish(l, w, null).full[0])?.role;
  if (p.everyone) wanted = wanted.map((l) => ({ ...l, qty: l.qty > 1 || SHARED.has(role(l)) ? (l.qty ?? 1) * n : null })); // «каждому по пицце и коле»
  const main = (l) => !SHARED.has(role(l) ?? 'drink'); // «чай и бешбармак»: ресторан выбираем по бешбармаку
  const first = wanted.some(main) ? main : (l) => !role(l); // «кола и пицца с ананасами»: сначала о пицце, которой нет
  if (!alone && !first(wanted[0]) && wanted.some(first)) wanted = [...wanted.filter(first), ...wanted.filter((l) => !first(l))];
  let options = null, many = null;
  const seen = {}, covers = (r) => (seen[r] ??= wanted.reduce((k, l) => { const [x] = findDish(l, w, r).full; return k + (x ? 1 + 0.1 * (l.words ?? []).every((q) => x.key.split(' ').includes(q)) : 0); }, 0)); // сколько названных блюд есть в ресторане; «американо» — не «Американ боул»
  const now1 = (x) => s.cart?.items.some((i) => i.id === x.id);

  for (const line of wanted) {
    const { label } = line;
    const here = findDish(line, w, rest);
    if (here.full.length) {
      // Лучше ресторан, где есть все названные блюда, он открыт, блюдо подходит под ограничения и бюджет
      const cost = (x) => x.price * portions(x, line, n, alone);
      const inBudget = !w.budget || here.full.some((x) => cost(x) <= w.budget);
      const rate = (x) => covers(x.rest) * 8 + (near(x.rest) ? 4 : 0) + (allowed(x, w) ? 2 : 0) + (w.spicy && x.spicy ? 1.5 : 0) + (w.some?.length && w.some.every((g) => insteadFor(x, w, g.key)) ? 1.5 : 0) + (!w.budget || cost(x) <= w.budget ? 1 : 0) + (inBudget && !here.whole && !p.cheaper && now1(x) ? 0.5 : 0);
      const best = [...here.full].sort((a, b) => rate(b) - rate(a) || (inBudget && !p.cheaper ? 0 : a.price - b.price))[0]; // бюджета не хватает или просят недорогое
      const asked = here.whole || line.size ? here.full[0] : best;
      ask(s, 'wish', here.whole ? asked.name : titleOf(line.head ?? line.stems[0]));
      if (best.name !== asked.name || (line.size && best.size !== asked.size)) { // блюдо названо точно, а предлагаем другое: говорим почему
        const why = !allowed(asked, w) ? say('не подходит под ваши пожелания', 'тілегіңізге сай келмейді') : !near(asked.rest) ? say(`к этому времени не приготовят: ${asked.rest} работает ${hoursText(asked.rest)}`, `бұл уақытқа дайын болмайды: ${asked.rest} жұмыс уақыты ${hoursText(asked.rest)}`) : say(`стоит ${money(asked.price)}, это выше вашего бюджета`, `бағасы ${money(asked.price)}, бюджетіңізден артық`);
        out.push(say(`${named(asked)} ${why}. Близкое блюдо: ${named(best)}.`, `${named(asked)} ${why}. Ұқсас тағам: ${named(best)}.`));
      } else out.push(offSize(best, line, say));
      if (w.spicy === false && best.spicy) out.push(say(`${quote(best.name)} отмечено как острое, неострого варианта не нашёл.`, `${quote(best.name)} ащы деп белгіленген, ащы емес нұсқасын таппадым.`));
      if (w.spicy && !best.spicy && !SHARED.has(best.role)) out.push(say(`${quote(best.name)} в меню не отмечено как острое.`, `${quote(best.name)} мәзірде ащы деп белгіленбеген.`));
      if (p.ask.what) out.push(aboutDish(best, say));
      if (best.role === 'group' && !best.serves) out.push(say(`На сколько человек ${quote(best.name)}, в меню не указано: уточнит оператор.`, `${quote(best.name)} неше адамға екені мәзірде жазылмаған, оператор нақтылайды.`));
      found.push({ x: best, line }); rest ??= best.rest;
      if (alone) others = here.full.filter((x) => x.id !== best.id && allowed(x, w) && !(x.rest === best.rest && x.name === best.name && x.size === best.size)).slice(0, p.ask.which ? 6 : 2);
      continue;
    }
    // Точного блюда нет: говорим об этом и ищем ближайшее в базе
    const all = rest ? findDish(line, w, null) : here;
    const list = all.full.length ? all.full : all.near;
    const nowhere = !all.full.length;
    ask(s, nowhere ? 'missing' : 'wish', nowhere ? heard(label) : titleOf(line.head ?? line.stems[0]));
    if (rest) out.push(say(`В ${rest} «${label}» нет${p.rest ? `, это ${ABOUT[rest][0]}` : ''}.${nowhere ? ' В меню группы точно такого блюда я тоже не нашёл.' : ''}`,
      `${rest} мәзірінде «${label}» жоқ.${nowhere ? ' Топтың басқа мейрамханаларынан да дәл мұндай тағам таппадым.' : ''}`));
    else if (s.accepted && s.pending !== 'offer') out.push(say(`Не понял «${label}»: такого блюда в меню нет.`, `«${label}» түсініксіз: мәзірде мұндай тағам жоқ.`));
    else out.push(say(`«${label}» в меню группы не нашёл.`, `«${label}» топ мәзірінен табылмады.`));
    if (found.length && all.full.length) out.push(say(`Есть в ${all.full[0].rest}: ${quote(all.full[0].name)} за ${money(all.full[0].price)}, можно отдельным заказом.`, `${all.full[0].rest} мейрамханасында бар: ${quote(all.full[0].name)}, ${money(all.full[0].price)}, бөлек тапсырыспен алуға болады.`));
    if (found.length && nowhere) { const x = here.near.find((y) => allowed(y, w)); if (x) out.push(say(`Похожее блюдо: ${quote(x.name)}, ${money(x.price)}.`, `Ұқсас тағам: ${quote(x.name)}, ${money(x.price)}.`)); }
    if (!list.length || found.length) continue; // к выбранному ресторану чужое не добавляем
    if (nowhere) {
      const fits = list.filter((y) => allowed(y, w) && (!/group|combo/.test(y.role) || w.people >= COMPANY || line.stems.includes('комб'))), names = new Set();
      const like = (fits.some((y) => near(y.rest)) ? fits.filter((y) => near(y.rest)) : fits).filter((y) => !names.has(y.name) && names.add(y.name)).slice(0, 3);
      if (like.length && !options && !(s.cart && s.accepted)) [options, many] = [like, line.qty]; // заказ уже оформляем: «Мира 5» не должно превратиться в выбор блюда
      continue;
    }
    const x = pick(list);
    found.push({ x, line: { ...line, stems: [line.head ?? line.stems[0]], unknown: [] } }); rest = x.rest;
    out.push(say(`Есть ${quote(x.name)} в ${x.rest} за ${money(x.price)}.`, `${x.rest} мейрамханасында ${quote(x.name)} бар, бағасы ${money(x.price)}.`));
  }

  if (options) { // остальное из просьбы добавим к выбранному
    Object.assign(s, { pending: 'choose', options: options.map((y) => y.id), many, along: found.map(({ line }) => `${line.qty ?? ''} ${line.label}`.trim()) });
    return join(out, `${say('Похожее из меню:', 'Мәзірдегі ұқсас тағамдар:')}\n${options.map((y, i) => `${i + 1}. ${quote(y.name)} (${y.rest}, ${money(y.price)})`).join('\n')}`, say('Что выбрать? Напишите номер или название.', 'Қайсысын таңдайсыз? Нөмірін немесе атауын жазыңыз.'));
  }
  if (!found.length) {
    if (!s.cart) s.pending = 'collect';
    const real = s.cart ? [] : suggest({ ...w, people: 1 }, now).sets.map((x) => byId.get(x.items[0].id)).map((x) => `${quote(x.name)} (${x.rest}, ${money(x.price)})`);
    if (real.length) out.push(say(`Из меню могу предложить ${real.join(' или ')}.`, `Мәзірден ${real.join(' немесе ')} ұсына аламын.`));
    out.push(s.cart ? question(s, now, say) : say('Напишите, что выбрали, или кухню (казахская, узбекская, турецкая, азиатская, европейская), число гостей и бюджет.', 'Таңдағаныңызды немесе ас үйді (қазақ, өзбек, түрік, азия, еуропа), адам санын және бюджетті жазыңыз.'));
    return join(out);
  }

  // Вместе дороже бюджета: самое дорогое меняем на такое же блюдо дешевле
  const bill = () => sum(found.map(({ x, line }) => ({ x, qty: portions(x, line, n, alone) })));
  for (const f of [...found].sort((a, b) => b.x.price - a.x.price)) {
    if (!w.budget || bill() <= w.budget) break;
    f.x = [f.x, ...findDish(f.line, w, rest).full.filter((x) => allowed(x, w))].sort((a, b) => a.price - b.price)[0];
  }

  const cart = { rest, items: [] };
  for (const { x, line } of found) {
    let qty = portions(x, line, n, alone);
    const instead = [];
    // «Плов на шестерых, двое не едят мясо»: четыре плова и двоим что-то другое
    if (!line.qty && x.serves === 1 && !SHARED.has(x.role)) for (const g of w.some || []) {
      const other = insteadFor(x, w, g.key, w.budget ? (w.budget - x.price * (qty - g.n)) / g.n : Infinity);
      if (other === x) continue;
      if (!other) continue; // об этом скажут warnings()
      qty -= g.n; instead.push({ id: other.id, qty: g.n });
    }
    if (qty > 0) addItem(cart, x.id, qty, line);
    for (const i of instead) addItem(cart, i.id, i.qty); // двум группам может подойти одно и то же блюдо
  }
  setCart(s, cart, 'named');
  if (p.branchHint != null && restByName.get(rest).branches.length > 1) s.order.branch = p.branchHint;
  s.variant = 0;
  const t = total(s.cart), card = out.length;
  out.push(`${rest} (${about(rest, say)}):\n${lines(s.cart, say)}\n${say('Итого', 'Барлығы')}: ${money(t)}${!p.yes && near(rest) ? timeLine(s, now, say) : ''}`);
  if (w.budget && t > w.budget) {
    const { x } = found[0], fit = alone && s.cart.items.length === 1 ? Math.floor(w.budget / x.price) : 0; // сколько таких блюд войдёт в бюджет
    out.push(say(`Это на ${money(t - w.budget)} больше вашего бюджета ${money(w.budget)}.${fit ? ` На эти деньги выйдет ${fit} шт. за ${money(fit * x.price)}: напишите «${fit} шт.».` : ''} Чтобы собрать набор в рамках бюджета, напишите «другой вариант».`,
      `Бұл ${money(w.budget)} бюджетіңізден ${money(t - w.budget)} артық.${fit ? ` Бұл ақшаға ${fit} дана шығады, ${money(fit * x.price)}: «${fit} дана» деп жазыңыз.` : ''} Бюджетке сай жиынтық керек болса, «басқа нұсқа» деп жазыңыз.`));
  }
  const warn = out.push(warnings(s, say)) - 1;
  if (knownAllergyConflict(s)) return join(out, say('В корзине есть блюдо с указанным аллергеном. Напишите «другой вариант» для замены или дождитесь оператора; не отправляю заказ.', 'Себетте аллергені бар тағам бар. Ауыстыру үшін «басқа нұсқа» деп жазыңыз немесе операторды күтіңіз. Тапсырыс жіберілмейді.'));
  if (p.or) others = findDish(p.or, w, null).full.filter((x) => allowed(x, w)).slice(0, 1); // «плов или лагман»
  if (others.length) { const l = others.map((x) => `${quote(x.name)} (${x.fit ? `${x.portion}, ` : ''}${x.rest}, ${money(x.price)})`).join(', '); out.push(say(`Ещё есть: ${l}.`, `Тағы бар: ${l}.`)); }
  if (p.rests.length > 1) out.push(say(`Один заказ оформляю в одном ресторане. ${p.rests.slice(1).join(', ')}: отдельным заказом после этого.`, `Бір тапсырысты бір мейрамханадан рәсімдеймін. ${p.rests.slice(1).join(', ')}: содан кейін бөлек тапсырыспен.`));
  if (!near(rest) && !(p.time?.at < now + LEAD)) { // об опоздании уже сказали
    const e = earliest(rest, w.mode, now, s.at ?? s.from ?? 0);
    if (e) out.push(say(`${rest} к этому времени заказ не выполнит: часы работы ${hoursText(rest)}. Ближайшее время: ${when(e, now, 'ru')}.`, `${rest} бұл уақытқа үлгермейді: жұмыс уақыты ${hoursText(rest)}. Ең жақын уақыт: ${when(e, now, 'kk')}.`));
  }
  if (p.yes || filled(s)) { s.accepted = true; out.push(question(s, now, say)); if (s.pending === 'confirm') out[card] = out[warn] = ''; } else out.push(say('Оформляем?', 'Рәсімдейміз бе?')); // в итоговой проверке список блюд и так есть
  return join(out);
}

/** Гость назвал все поля и отказался от добавок: можно сразу показать итоговую проверку. */
const filled = (s) => s.upsold && s.order.mode && (s.order.mode === 'pickup' || (s.order.zone && s.order.address)) && s.order.pay && (s.at || s.asap || s.order.time);

// ---------------------------------------------------------------- корзина
const SHARED = new Set(['drink', 'dessert', 'side', 'bread', 'sauce', 'salad', 'bakery', 'snack']);
const portions = (x, line, n, alone) => line.qty ?? ((SHARED.has(x.role) && !alone) || !x.serves ? 1 : Math.ceil(n / x.serves)); // «кофе на двоих» — два, «донер и кола на двоих» — одна кола
function addItem(cart, id, qty, line) { const i = cart.items.find((x) => x.id === id); if (i) i.qty += qty; else cart.items.push({ id, qty, line }); }
const inRest = (line, rest) => findDish(line, {}, rest);
/** Позиция заказа, о которой говорит гость. same — это точно она, а не блюдо с похожим названием. */
const inCart = (line, cart, same) => { const { full, whole } = inRest(line, cart.rest), list = same && whole ? full.slice(0, 1) : full; return cart.items.find((i) => list.some((x) => x.id === i.id)); };

/** Блюда из заказа снова в виде просьбы: гость уточнил число людей, количество или бюджет. */
const again = (s, p, count) => s.cart.items.map(({ id, qty, line }) => {
  const x = byId.get(id), recount = p.people && (s.cart.items.length === 1 || !SHARED.has(x.role));
  return { ...(line ?? { stems: x.nameStems, unknown: [], head: x.nameStems[0], label: x.name }), qty: count || (recount ? null : qty) };
});

const asLine = (x) => ({ stems: x.nameStems, unknown: [], head: x.nameStems[0], label: x.name, name: x.key });
/** Заказ уже собран: «и колу», «2 донера», «айран не надо» меняют его, а не начинают новый. */
function refine(s, p) {
  const { cart } = s, own = s.special === 'named' || s.accepted; // гость сам назвал блюда или уже согласился
  const resize = p.size ? cart.items.flatMap((item) => ((x) => (x ? [{ item, x }] : []))(menu.find((x) => x.id !== item.id && x.rest === cart.rest && x.base === byId.get(item.id).base && (x.size === p.size || x.fit === p.size)))) : []; // «лучше большой», «замени на 500 г»
  if (resize.length) { p.resize = resize; p.other = false; }
  if (p.times) { // «удвой заказ», «всего по две», «колу в два раза больше»
    const named = p.dishes.filter((d) => inCart(d, cart)), list = named.length ? cart.items.filter((i) => named.some((d) => inCart(d, cart) === i)) : cart.items;
    p.scale = list.map((i) => [i, Math.min(99, p.times.each || i.qty * p.times.n)]); p.dishes = p.dishes.filter((d) => !named.includes(d)); p.no = p.other = false;
  }
  // «Одну оставь», «убери один»: сколько порций остаётся или уходит. Блюдо названо в сообщении или в заказе одно, иначе спросим какое
  const few = p.leave ?? p.take;
  if (few) {
    const item = few.line ? inCart(few.line, cart) : cart.items.length === 1 && cart.items[0], qty = item && (p.leave ? item.qty - few.n : few.n), about = (d) => inCart(d, cart) === item;
    if (!few.line && !item) p.which = { n: few.n, leave: !!p.leave };
    else if (item) {
      p.dishes = p.dishes.filter((d) => !about(d)); if (qty > 0) p.only = p.only?.filter((d) => !about(d));
      if (qty < 0) p.dishes.push({ ...few.line, qty: few.n }); else if (!qty) { p.refused = p.refused.filter((d) => !about(d)); if (s.pending === 'offer') p.no = false; } else if (p.refused.some(about)) p.refused.filter(about).forEach((d) => { d.qty = qty; }); else p.refused.push({ ...asLine(byId.get(item.id)), qty });
    }
  }
  p.refused = p.refused.flatMap((d) => { const all = d.many ? cart.items.map((i) => byId.get(i.id)).filter((x) => x.role === d.role).map(asLine) : []; return all.length ? all : [d]; }); // «напитки не нужны» — все напитки
  const from = p.swap && inCart(p.swap, cart);
  if (from) for (const d of p.dishes) d.qty ??= p.swap.qty ?? from.qty; // «замени айран на колу»: было два айрана, будет две колы
  const offered = (d) => s.pending === 'upsell' && inRest(d, cart.rest).full.some((x) => x.id === s.extra.id);
  const isDish = ({ line }) => line && (inCart(line, cart) || offered(line)); // «без айрана» — отказ от блюда, «без кинзы» — пожелание к составу
  p.refused.push(...p.notes.filter(isDish).map((x) => x.line)); p.notes = p.notes.filter((x) => !isDish(x));
  if (p.remove) for (const d of p.refused.filter((x) => !x.head)) { p.refused.splice(p.refused.indexOf(d), 1); p.notes.push({ text: `убрать: ${d.label}` }); } // «убери кинзу»
  const side = (d) => SHARED.has((inRest(d, cart.rest).full[0] ?? (own ? findDish(d, {}, null).full[0] : null))?.role);
  if (p.done && !p.add && !p.also && !p.keep && p.dishes.some((d) => !side(d))) p.only ??= [...p.dishes]; // «два донера, больше ничего» — без колы, но «колу, больше ничего» — добавка
  const enough = own && p.only ? p.refused.filter((d) => d.enough && inCart(d, cart)) : []; // «не добавляй донер, только воды две»: донер гость назвал сам, он остаётся
  if (enough.length) { p.refused = p.refused.filter((d) => !enough.includes(d)); p.no = false; p.only = undefined; p.keep = true; p.stays = enough.map((d) => byId.get(inCart(d, cart).id).name); }
  const only = (p.only ?? []).map((d) => inCart(d, cart)).filter(Boolean); // «оставь только донер», «мне только айран»
  if (only.length) p.refused.push(...cart.items.filter((i) => !only.includes(i) && !p.refused.some((d) => inCart(d, cart) === i)).map(({ id }) => asLine(byId.get(id))));
  if (!p.remove && p.refused.length && p.refused.every((d) => d.head && !inCart(d, cart) && side(d) && !offered(d))) { p.no = false; p.done = s.upsold = true; } // «напитки не нужны», а их в заказе и нет: заказ остаётся
  p.drop = p.refused.filter((d) => p.remove || inCart(d, cart));
  if (p.refused.some(offered)) p.no = true;
  if (!p.remove && cart.items.every((i) => p.drop.some((d) => !(d.qty < i.qty) && inRest(d, cart.rest).full.some((x) => x.id === i.id)))) { p.drop = []; p.also = false; } // отказ от всего заказа
  if (!p.dishes.length && /dessert|coffee/.test(p.kind) && (own || p.add || p.also)) { p.dishes = [p.kind === 'coffee' ? COFFEE : DESSERT]; delete p.kind; }
  if (s.pending === 'upsell' && /(?<![а-я])(только|тек|гана)(?![а-я])/.test(p.text) && p.dishes.length && p.dishes.every((d) => inCart(d, cart))) { p.no = s.upsold = true; p.dishes = p.dishes.filter((d) => d.qty); } // «нет, только донер», «оставь только одну колу»
  if (!p.dishes.length || p.add) return;

  const instead = s.pending === 'offer' && !p.also && !p.keep && !p.drop.length && (p.no || /лучше/.test(p.text)); // «нет, лучше плов»
  const known = (d) => (inCart(d, cart, true) ? own && !p.people && !p.budget : side(d));
  const swapped = p.drop.length && p.dishes.every((d) => inRest(d, cart.rest).full.length); // «не надо донер, хочу пиццу»: кола остаётся
  p.add = !p.other && !p.rest && !p.cuisine && !instead && (p.also || p.keep || swapped || p.dishes.every(known));
  p.same = p.add && !p.also; // «2 донера» — всего два, «ещё 2 донера» — плюс два
  if (!p.add) p.drop = [];
}

function editCart(s, p, say) {
  const out = [];
  const resize = (item, x, qty) => {
    Object.assign(item, { id: x.id, qty: qty || item.qty, line: { ...asLine(x), size: x.size } });
    out.push(say(`Теперь в заказе ${item.qty > 1 ? `${item.qty} × ` : ''}${named(x)} за ${money(x.price * item.qty)}.`, `Енді тапсырыста ${item.qty > 1 ? `${item.qty} × ` : ''}${named(x)}, ${money(x.price * item.qty)}.`));
  };
  for (const { item, x } of p.resize ?? []) resize(item, x, p.resize.length === 1 && p.count);
  for (const [item, qty] of p.scale ?? []) { item.qty = qty; out.push(say(`В заказе ${qty} × ${quote(byId.get(item.id).name)}.`, `Тапсырыста ${qty} × ${quote(byId.get(item.id).name)}.`)); }
  if (p.more && !p.dishes.length) { // «и ещё такой же»: последнее блюдо
    const last = s.cart.items.at(-1), name = quote(byId.get(last.id).name);
    last.qty += p.more; out.push(say(`Теперь в заказе ${last.qty} × ${name}.`, `Енді тапсырыста ${last.qty} × ${name}.`));
  }
  for (const line of p.dishes) {
    const { label } = line, list = inRest(line, s.cart.rest).full, have = inCart(line, s.cart, true), qty = line.qty ?? 1;
    const gone = have && line.anew && p.drop.find((d) => inCart(d, s.cart) === have); // «убери колу, но добавь две колы»: сначала убираем, потом добавляем
    if (have && (gone || p.same)) {
      if (gone) { have.qty = Math.max(0, have.qty - (gone.qty ?? have.qty)) + qty; p.drop = p.drop.filter((d) => d !== gone); } else if (line.qty) have.qty = line.qty;
      out.push(say(`В заказе ${have.qty} × ${quote(byId.get(have.id).name)}.`, `Тапсырыста ${have.qty} × ${quote(byId.get(have.id).name)}.`));
      continue;
    }
    const x = have ? byId.get(have.id) : list.find((y) => allowed(y, s.want)) ?? list[0];
    if (!x) { p.drop = p.drop.filter((d) => d !== p.swap); // замены нет — прежнее блюдо остаётся
      const nowhere = !findDish(line, {}, null).full.length, like = nowhere && inRest(line, s.cart.rest).near.find((y) => allowed(y, s.want));
      if (nowhere) ask(s, 'missing', heard(label));
      if (nowhere) out.push(say(`«${label}» в меню группы нет.${like ? ` Похожее в ${s.cart.rest}: ${quote(like.name)} за ${money(like.price)}.` : ''}`, `Топ мәзірінде «${label}» жоқ.${like ? ` ${s.cart.rest} мейрамханасында ұқсас тағам бар: ${quote(like.name)}, ${money(like.price)}.` : ''}`));
      else out.push(say(`«${label}» в ${s.cart.rest} нет, а один заказ оформляю в одном ресторане. Для нового заказа напишите «отмена».`, `${s.cart.rest} мәзірінде «${label}» жоқ, ал бір тапсырыс бір мейрамханадан рәсімделеді. Жаңа тапсырыс үшін «бас тарту» деп жазыңыз.`));
      const [drink] = inRest(DRINK, s.cart.rest).full;
      if (drink && /^(чай|шай|кол[ау]|кофе|сок|сусын|морс|компот|айран|лимонад|напит)/.test(label)) out.push(say(`Из напитков есть ${quote(drink.name)} за ${money(drink.price)}.`, `Сусындардан ${quote(drink.name)} бар, ${money(drink.price)}.`));
      continue;
    }
    const twin = p.same && s.cart.items.find((i) => i.id !== x.id && byId.get(i.id).base === x.base); // «капучино», а потом «капучино L»
    if (twin) { resize(twin, x, line.qty); continue; }
    addItem(s.cart, x.id, qty, line); if (offSize(x, line, say)) out.push(offSize(x, line, say));
    if (x.role === 'drink' || x.role === 'dessert' || s.pending === 'upsell') s.upsold = true; // гость уже выбрал сам
    const what = `${qty > 1 ? `${qty} × ` : ''}${quote(x.name)}`;
    out.push(say(`Добавил ${what} за ${money(x.price * qty)}.`, `${what} қостым, ${money(x.price * qty)}.`));
  }
  for (const line of p.drop) {
    const { label } = line, item = inCart(line, s.cart), i = s.cart.items.indexOf(item);
    if (i < 0) out.push(say(`«${label}» в заказе нет.`, `Тапсырыста «${label}» жоқ.`));
    else if (line.qty && line.qty < item.qty) { // «убери одну колу»
      const name = quote(byId.get(item.id).name); item.qty -= line.qty;
      out.push(say(`Убрал ${line.qty} × ${name}, осталось ${item.qty}.`, `${line.qty} × ${name} алып тасталды, ${item.qty} қалды.`));
    }
    else if (s.cart.items.length === 1) out.push(say('Это единственное блюдо в заказе. Чтобы начать заново, напишите «отмена».', 'Бұл тапсырыстағы жалғыз тағам. Қайта бастау үшін «бас тарту» деп жазыңыз.'));
    else { const { name } = byId.get(s.cart.items[i].id); s.cart.items.splice(i, 1); out.push(say(`Убрал ${quote(name)}.`, `${quote(name)} алып тасталды.`)); }
  }
  for (const name of p.stays ?? []) out.push(say(`${quote(name)} в заказе остаётся. Если не нужно, напишите «убери ${name}».`, `${quote(name)} тапсырыста қалады. Керек болмаса, «${name} алып таста» деп жазыңыз.`));
  const t = total(s.cart), over = s.want.budget && t > s.want.budget;
  out.push(say(`Сумма блюд: ${money(t)}.${over ? ` Это выше бюджета ${money(s.want.budget)}.` : ''}`, `Тағамдар сомасы: ${money(t)}.${over ? ` Бұл ${money(s.want.budget)} бюджеттен жоғары.` : ''}`));
  return out.join('\n');
}

/** Что известно о блюде: только текст из меню. */
const priceOf = (x) => `${quote(x.name)}${x.portion ? ` (${x.portion})` : ''}: ${money(x.price)}.`;
const aboutDish = (x, say) => `${priceOf(x)} ${x.description || x.composition ? `${x.description || x.composition}${/[.!]$/.test(x.description) ? '' : '.'} ${say('Полного состава в базе нет.', 'Базада толық құрам жоқ.')}` : say('Описания в меню нет, состав подскажет оператор.', 'Мәзірде сипаттамасы жоқ, құрамын оператор айтады.')}`;
const SECTIONS = { main: ['Основные блюда', 'Негізгі тағамдар'], breakfast: ['Завтраки', 'Таңғы ас'], combo: ['Комбо', 'Комбо'], soup: ['Супы', 'Сорпалар'], salad: ['Салаты', 'Салаттар'], snack: ['Закуски', 'Тіскебасарлар'], side: ['Гарниры', 'Гарнирлер'], bakery: ['Выпечка', 'Қамыр тағамдары'], dessert: ['Десерты', 'Десерттер'], drink: ['Напитки', 'Сусындар'], sauce: ['Соусы', 'Соустар'], kids: ['Детское меню', 'Балалар мәзірі'] };

const inSection = (x, role) => x.role === role || (role === 'soup' && x.category === 'Супы'); // рамен в подборе — второе, но в меню он в разделе супов
/** «Что есть в Sarqyt?», «какие напитки?», «из чего долма?», «а сколько стоит плов?» — ответ по меню или null, если спрашивали о другом. */
function menuInfo(s, p, say, answered) {
  const rest = p.rest ?? s.cart?.rest ?? s.look, title = (role) => say(...SECTIONS[role]);
  const some = (r, role, count) => { // несколько блюд из разных мест раздела
    const list = menu.filter((x) => x.rest === r && inSection(x, role) && allowed(x, s.want) && x.price <= (p.budget ?? Infinity)), step = Math.ceil(list.length / count);
    return list.length ? list.filter((_, i) => i % step === 0).map((x) => `${quote(x.name)} ${money(x.price)}`).join(', ') + (list.length > count ? say(` и другие, всего ${list.length}`, ` және басқалары, барлығы ${list.length}`) : '') : '';
  };
  const only = !s.cart && p.dishes.length && p.dishes.every((d) => d.role === 'drink' && !d.qty) ? ['drink'] : null; // «хочу что-нибудь попить»
  if (p.sections || only) return (p.sections ?? only).map((role) => {
    const list = rest ? [rest] : restaurants.map((r) => [r.name, menu.filter((x) => x.rest === r.name && inSection(x, role)).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r]) => r);
    return list.map((r) => { const l = some(r, role, rest ? 6 : 3); return l ? `${title(role)}, ${r}: ${l}.` : say(`В ${r} раздела «${title(role)}» нет.`, `${r} мәзірінде «${title(role)}» бөлімі жоқ.`); }).join('\n');
  }).join('\n\n');
  const [d] = p.dishes, base = !p.ask.top || p.cuisine || p.budget ? [] : d ? findDish(d, {}, rest).full : menu.filter((x) => (!rest || x.rest === rest) && (p.kind ? x.role === p.kind : /main|soup|breakfast/.test(x.role)));
  if (base.length) { // «какое самое дешёвое блюдо?», «самый дешёвый напиток»
    const low = /дешев|недорог|арзан|бюджет/.test(p.ask.top), list = base.filter((x) => allowed(x, s.want)).sort((a, b) => (low ? a.price - b.price : b.price - a.price)).slice(0, 3);
    if (!list.length) return say('Под ваши пожелания такого в меню нет.', 'Тілегіңізге сай мұндай тағам мәзірде жоқ.'); // «без мяса», а спрашивает про донер
    if (d || p.kind) return `${low ? say('Самые недорогие', 'Ең арзандары') : say('Самые дорогие', 'Ең қымбаттары')}: ${list.map((x) => `${quote(x.name)} (${x.rest}, ${money(x.price)})`).join(', ')}.`;
    return `${low ? say('Самые недорогие блюда', 'Ең арзан тағамдар') : say('Самые дорогие блюда', 'Ең қымбат тағамдар')}: ${list.map((x) => `${quote(x.name)} (${x.rest}, ${money(x.price)})`).join(', ')}.`;
  }
  if (p.ask.list && rest && !p.dishes.length && !p.cuisine && !p.kind && !p.people && !p.budget && !p.exclude.length && p.spicy === undefined)
    return `${rest} (${about(rest, say)}):\n${Object.keys(SECTIONS).map((role) => [role, some(rest, role, role === 'main' ? 4 : 2)]).filter(([, l]) => l).map(([role, l]) => `• ${title(role)}: ${l}`).join('\n')}`;
  if (!s.cart || (p.yes && !p.asking) || p.add || p.ask.freeDelivery) return null;
  if (p.asking && p.budget && p.dishes.length && p.dishes.every((d) => inCart(d, s.cart)) && /(?<![а-я])(?:хват[аи]|жете|шыга|выйдет|получится|уложи|укладыв|влез|потян)/.test(p.text)) return null;
  if (p.asking && !(p.budget && p.dishes.length) && /(?<![а-я])(?:хватит|жете(?:ди)?|на сколько (?:человек|персон)|неше адам|это на (?:\d|одного))/.test(p.text)) { // «этого хватит на троих?»
    const n = full(s.cart).reduce((a, { x, qty }) => a + (SHARED.has(x.role) ? 0 : (x.serves || 1) * qty), 0) || 1;
    return say(`По меню это порции на ${persons(n)}.${p.people > n ? ` Чтобы пересчитать, напишите «на ${persons(p.people)}».` : ''}`, `Мәзір бойынша бұл ${n} адамға арналған.${p.people > n ? ` Қайта есептеу үшін «${p.people} адамға» деп жазыңыз.` : ''}`);
  }
  if (p.people) return null;
  const bare = p.dishes.length && p.dishes.every((x) => INGREDIENT.test(x.words[0])) && !/(?<![а-я])(?:есть|бар)(?![а-я])/.test(p.text); // «мясо какое?», «соус отдельно?»
  if (p.about || (p.asking && bare)) { // «он с говядиной?», «он без лука?»: описание того, что в заказе
    const own = p.dishes.filter((x) => x.head && !INGREDIENT.test(x.words[0]));
    if (own.length < p.dishes.length || p.exclude.length || p.notes.length) return full(s.cart).slice(0, 5).map((i) => aboutDish(i.x, say)).join('\n');
  }
  const more = () => (p.asking && !p.cheaper && (!p.other || p.dishes.length) ? asked(s, p, say, answered) : null);
  if (!(p.ask.what || p.ask.price || p.ask.sum)) return more();
  const items = p.dishes.map((d) => ({ x: byId.get(inCart(d, s.cart)?.id) ?? inRest(d, s.cart.rest).full[0] ?? findDish(d, {}, null).full[0], qty: d.qty ?? 1 }));
  if (items.length) return items.every((i) => i.x) ? items.map(({ x, qty }) => `${p.ask.what ? aboutDish(x, say) : priceOf(x)}${qty > 1 ? ` ${qty} × ${money(x.price)} = ${money(qty * x.price)}.` : ''}${x.rest === s.cart.rest ? p.ask.what ? '' : say(` Вместе с заказом выйдет ${money(total(s.cart) + qty * x.price)}.`, ` Тапсырыспен бірге ${money(total(s.cart) + qty * x.price)} болады.`) : say(` Это в ${x.rest}, отдельным заказом.`, ` Бұл ${x.rest} мейрамханасында, бөлек тапсырыспен.`)}`).join('\n') : more();
  if (s.pending === 'upsell' && !p.ask.sum) return aboutDish(byId.get(s.extra.id), say);
  if (p.ask.what) return full(s.cart).slice(0, 5).map((i) => aboutDish(i.x, say)).join('\n');
  return /offer|confirm/.test(s.pending) ? '' : say(`Сумма блюд: ${money(total(s.cart))}.`, `Тағамдар сомасы: ${money(total(s.cart))}.`);
}

/** «Есть кола?», «какие роллы есть в Wok Point?», «что есть без мяса?» посреди заказа: отвечаем, а добавляем только после «да». */
function asked(s, p, say, answered) {
  const rest = p.rest ?? s.cart.rest, list = (l) => l.slice(0, 6).map((x) => `${quote(x.name)} ${money(x.price)}`).join(', ');
  const offer = (x, qty, text) => { Object.assign(s, { pending: 'upsell', extra: { id: x.id, qty, notes: p.notes.map((n) => n.text) } }); p.offered = true; return text; };
  const extra = ADVICE.test(p.text) && !p.rest && !p.ask.which && upsell(s.cart, s.want, s.order, freeFrom(s)); // «что посоветуете к донеру?»
  if (extra) { const x = byId.get(extra.id); return offer(x, extra.qty, say(`К заказу могу предложить ${quote(x.name)}${extra.qty > 1 ? ` × ${extra.qty}` : ''} за ${money(x.price * extra.qty)}. Добавить?`, `Тапсырысқа ${quote(x.name)}${extra.qty > 1 ? ` × ${extra.qty}` : ''} ұсына аламын, ${money(x.price * extra.qty)}. Қосайын ба?`)); }
  if (p.cuisine || p.kind === 'kids') { // «а казахская кухня есть?»: заказ не бросаем
    const names = rank(p.cuisine ? { cuisine: p.cuisine } : { kind: 'kids', kids: 1 }).slice(0, 2);
    return names.includes(rest) ? null : say(`Есть в ${names.join(' и ')}, это отдельный заказ. Чтобы начать его вместо этого, напишите «хочу в ${names[0]}».`, `${names.join(' және ')} мейрамханасында бар, ол бөлек тапсырыс. Оның орнына бастау үшін «${names[0]} қалаймын» деп жазыңыз.`);
  }
  if (!p.dishes.length && /dessert|coffee/.test(p.kind)) p.dishes = [p.kind === 'coffee' ? COFFEE : DESSERT];
  if (!p.dishes.length) {
    if (!(p.exclude.length || p.spicy !== undefined) || !/(?<![а-я])(?:есть|бар|какие|что|кандай)(?![а-я])/.test(p.text)) return null;
    if (p.spicy) { const hot = menu.filter((x) => x.rest === rest && x.spicy && allowed(x, { exclude: [...(s.want.exclude ?? []), ...(s.order.ban ?? [])] })); return hot.length ? say(`${rest}, острое: ${list(hot)}.`, `${rest}, ащы: ${list(hot)}.`) : say(`В ${rest} острых блюд в меню не отмечено.`, `${rest} мәзірінде ащы тағам белгіленбеген.`); }
    const fit = menu.filter((x) => x.rest === rest && /main|soup|salad|side/.test(x.role) && allowed(x, { exclude: p.exclude, spicy: p.spicy })).sort((a, b) => (b.role === 'main') - (a.role === 'main') || a.price - b.price);
    const names = [...p.exclude, ...(p.spicy === false ? ['spicy'] : [])].map((k) => say(LIMIT[k].ru, LIMIT[k].kk)).join(', ');
    return fit.length ? say(`${rest}, ${names}: ${list(fit)}. Это по описаниям, полного состава в базе нет.`, `${rest}, ${names}: ${list(fit)}. Бұл сипаттама бойынша, базада толық құрам жоқ.`) : say(`В ${rest} блюд ${names} по описаниям нет.`, `${rest} мәзірінде сипаттама бойынша ${names} тағам жоқ.`);
  }
  const want = { ...s.want, exclude: [...(s.want.exclude ?? []), ...(s.order.ban ?? []), ...p.exclude], spicy: p.spicy ?? s.want.spicy }, many = p.ask.which || /(?<![а-я])(?:други[ех]|друг(?:ой|ая|ое)|баска)(?![а-я])/.test(p.text);
  const doubt = p.notes.length ? say(` Про «${p.notes.map((n) => n.text).join(', ')}» точно ответит оператор: полного состава в базе нет.`, ` «${p.notes.map((n) => n.text).join(', ')}» туралы оператор нақты айтады: базада толық құрам жоқ.`) : '';
  return p.dishes.map((d) => {
    const got = !many && !p.rest && inCart(d, s.cart), here = findDish(d, want, rest).full, [x] = here.filter((y) => allowed(y, want)), [other] = here.length ? [] : findDish(d, want, null).full;
    if (got) return answered ? '' : say(`В заказе уже ${got.qty} × ${quote(byId.get(got.id).name)}.`, `Тапсырыста ${got.qty} × ${quote(byId.get(got.id).name)} бар.`);
    if (many && here.length) return `${rest}: ${list(here)}.`;
    if (!x) {
      if (here.length) return say(`${quote(here[0].name)} есть, но не подходит под ваши ограничения.`, `${quote(here[0].name)} бар, бірақ шектеулеріңізге сай емес.`);
      if (!other) { ask(s, 'missing', heard(d.label)); return say(`«${d.label}» в меню группы нет.`, `Топ мәзірінде «${d.label}» жоқ.`); }
      return say(`В ${rest} «${d.label}» нет. Есть ${quote(other.name)} в ${other.rest} за ${money(other.price)}, это отдельный заказ.`, `${rest} мәзірінде «${d.label}» жоқ. ${other.rest} мейрамханасында ${quote(other.name)} бар, ${money(other.price)}, ол бөлек тапсырыс.`);
    }
    if (rest !== s.cart.rest) return say(`Есть ${quote(x.name)} в ${rest} за ${money(x.price)}, это отдельный заказ.`, `${rest} мейрамханасында ${quote(x.name)} бар, ${money(x.price)}, ол бөлек тапсырыс.`);
    const qty = d.qty ?? 1, what = `${quote(x.name)}${qty > 1 ? ` × ${qty}` : ''}`;
    if (p.dishes.length > 1) return say(`Есть ${what} за ${money(x.price * qty)}.`, `${what} бар, ${money(x.price * qty)}.`);
    return offer(x, qty, say(`Есть ${what} за ${money(x.price * qty)}.${doubt} Добавить в заказ?`, `${what} бар, ${money(x.price * qty)}.${doubt} Тапсырысқа қосайын ба?`));
  }).join('\n');
}

/** «А без острого?» — если выбранное уже подходит, набор не меняем. */
function keepCart(s, p, say) {
  if (p.budget || p.people || p.some.length || p.cheaper || p.any || p.family || p.kind || p.spicy === true) return null;
  return full(s.cart).every((i) => allowed(i.x, s.want)) ? warnings(s, say) : null;
}

// ---------------------------------------------------------------- оформление
function setZone(s, p) {
  const o = s.order, moved = o.zone && o.zone !== p.zone;
  if (moved) s.dnShown = false;
  if (moved || (p.place && o.place && o.place !== p.place)) o.address = o.place = null; // прежний адрес в другой зоне не годится
  o.zone = p.zone; o.place = p.place ?? o.place;
  return moved;
}
const addressOf = (o) => (o.place && placeOf(o.address) !== o.place ? `${o.place}, ${o.address}` : o.address); // «в Нур-Сити», а потом «Примерная 7»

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
  if (o.mode === 'delivery' && !o.zone && o.address) return ask('zone', say(`Адрес: ${o.address}. Это в городе или за городом (Нур-Сити, Келешек, Заречный, пригород)?`, `Мекенжайы: ${o.address}. Бұл қала ішінде ме, әлде қала сыртында ма (Нұр-Сити, Келешек, Заречный)?`));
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

  const free = total(s.cart) >= freeFrom(s), asked = [...wishes(s, say), ...(o.allergy ?? [])];
  const how = o.mode === 'pickup' ? say(`Самовывоз: ${branches[o.branch ?? 0].address}`, `Өзіңіз алып кетесіз: ${branches[o.branch ?? 0].address}`)
    : say(`Доставка ${o.zone === 'suburb' ? 'за город' : 'по городу'}: ${addressOf(o)}\nКурьер: ${free ? 'бесплатно' : `от ${money(COURIER)}, точную цену назовёт оператор`}`,
      `Жеткізу, ${o.zone === 'suburb' ? 'қала сырты' : 'қала іші'}: ${addressOf(o).replace('Нур-', 'Нұр-')}\nКурьер: ${free ? 'тегін' : `${moneyKk(COURIER)}, нақты бағаны оператор айтады`}`);
  const minimum = total(s.cart) + (o.mode === 'delivery' && !free ? COURIER : 0);
  const budgetWarning = s.want.budgetWithDelivery && s.want.budget && minimum > s.want.budget ? say('Минимум с доставкой: '+money(minimum)+', выше указанного общего бюджета '+money(s.want.budget)+'. Можно изменить заказ; точный тариф уточнит оператор.', 'Жеткізумен кемінде '+money(minimum)+', жалпы '+money(s.want.budget)+' бюджеттен жоғары. Тапсырысты өзгертуге болады.') : '';
  return ask('confirm', note, say('Проверьте заказ:', 'Тапсырысты тексеріңіз:'), budgetWarning,
    `${r}\n${lines(s.cart, say)}\n${say('Сумма блюд', 'Тағамдар сомасы')}: ${money(total(s.cart))}`,
    `${how}\n${say('Время', 'Уақыты')}: ${when(o.time, now, s.lang)}\n${say('Оплата', 'Төлем')}: ${say(...PAY[o.pay])}${asked.length ? `\n${say('Пожелания для оператора', 'Операторға тілектер')}: ${asked.join('; ')}` : ''}`,
    warnings(s, say), knownAllergyConflict(s) ? say('Сначала замените блюдо с аллергеном или дождитесь ответа оператора; заказ пока не отправляется.', 'Аллергені бар тағамды ауыстырыңыз немесе операторды күтіңіз. Тапсырыс әзірге жіберілмейді.') : say('Всё верно? Напишите «да», и я передам заказ оператору.', 'Бәрі дұрыс па? «Иә» деп жазыңыз, тапсырысты операторға жіберемін.'));
}

/** Пожелания, которые увидит оператор. Те же строки гость видит в итоговой проверке. */
function wishes({ want: w, order: o, cart }, say) {
  const spicy = w.spicy === false ? [full(cart).some((i) => i.x.servedSpicy) ? say('без острого, острый перец не класть', 'ащы емес, ащы бұрыш салмау') : say('без острого', 'ащы емес')] : [];
  return [...(o.notes || []), ...spicy, ...(w.exclude || []).map((k) => say(EXCLUDE[k].ru, EXCLUDE[k].kk)), ...(w.some || []).map(({ n, key }) => say(`${LIMIT[key].ru}: ${n} чел.`, `${LIMIT[key].kk}: ${n} адам`))];
}

const knownAllergyConflict = (s) => s.order.allergy?.some(x => ALLERGIC.test(x)) && full(s.cart).some(({x}) => (s.want.exclude ?? []).some(k => EXCLUDE[k]?.hit?.test(x.facts) && (EXCLUDE[k].hit.named?.test(x.facts) ?? true)));
function place(s, now, say, onOrder) {
  const o = s.order, sumItems = total(s.cart), { rest, items } = s.cart;
  if (knownAllergyConflict(s)) return say('В корзине есть блюдо с указанным аллергеном. Сначала замените его или дождитесь ответа оператора; заказ пока не передаю.', 'Себетте аллергені бар тағам бар. Алдымен ауыстырыңыз немесе оператордың жауабын күтіңіз; тапсырыс жіберілмеді.');
  if (!canServe(s.cart.rest, o.mode, o.time, now, o.branch)) return question(s, now, say);
  const notes = wishes(s, (ru) => ru);
  if (o.allergy) notes.push(`${o.allergy.some((x) => ALLERGIC.test(x)) ? 'АЛЛЕРГИЯ' : 'ЗДОРОВЬЕ'}, связаться с гостем: «${o.allergy.join('; ')}»`);
  if (o.callOperator) notes.push('гость просит оператора');
  const toDoor = o.mode === 'delivery';
  const id = onOrder({
    restaurant: s.cart.rest,
    items: full(s.cart).map(({ x, qty }) => ({ id: x.id, name: x.name, portion: x.portion, price: x.price, qty })),
    total: sumItems, mode: o.mode, zone: toDoor ? o.zone : null,
    address: toDoor ? addressOf(o) : restByName.get(s.cart.rest).branches[o.branch ?? 0].address,
    freeDelivery: toDoor && sumItems >= freeFrom(s), time: when(o.time, now, 'ru'), pay: PAY[o.pay][0], people: s.want.people ?? null, notes,
  });
  reset(s, { last: { id, rest, items, time: o.time, mode: o.mode, pay: o.pay } });
  return say(`Готово! Заказ № ${id} передан оператору. Он подтвердит состав и итоговую цену. Приятного аппетита!`, `Дайын! № ${id} тапсырыс операторға жіберілді. Ол құрамы мен соңғы бағаны растайды. Ас болсын!`);
}

// ---------------------------------------------------------------- справка
function faq(p, say, s, now) {
  const r = [], a = p.ask, one = p.rest ?? s.cart?.rest;
  const each = (f) => (one ? [one] : restaurants.map((x) => x.name)).map((n) => `• ${n}: ${f(n)}`).join('\n');
  if (a.wait) {
    const t = Math.min(...(one ? [one] : restaurants.map((x) => x.name)).map((x) => earliest(x, s.order.mode, now) ?? Infinity));
    r.push(s.order.time ? say(`Заказ оформляем на ${when(s.order.time, now, 'ru').replace(' в ', ' к ')}.`, `Тапсырыс уақыты: ${when(s.order.time, now, 'kk')}.`) : say(`На приготовление и доставку нужно не меньше ${LEAD} минут. Ближайшее время: ${when(t, now, 'ru')}.`, `Дайындау мен жеткізуге кемінде ${LEAD} минут керек. Ең жақын уақыт: ${when(t, now, 'kk')}.`));
  }
  if (a.payment) r.push(say('Оплатить можно через Kaspi, картой или наличными. Сейчас оплата тестовая, деньги не списываются.', 'Kaspi, карта немесе қолма-қол төлеуге болады. Қазір төлем тесттік, ақша алынбайды.'));
  if (a.min) r.push(say(`Минимальная сумма заказа в базе не указана. Доставка бесплатная от ${money(CITY)} по городу и от ${money(SUBURB)} за город, иначе курьер от ${money(COURIER)}.`, `Базада ең аз тапсырыс сомасы көрсетілмеген. Қала ішінде ${moneyKk(CITY)}, қала сыртына ${moneyKk(SUBURB)} бастап жеткізу тегін, әйтпесе курьер ${moneyKk(COURIER)}.`));
  if (a.cancel) r.push(say('Пока заказ не отправлен, его можно отменить: напишите «отмена». После отправки передам вашу просьбу оператору.', 'Тапсырыс жіберілгенше одан бас тартуға болады: «бас тарту» деп жазыңыз. Жіберілгеннен кейін өтінішіңізді операторға жеткіземін.'));
  if (a.other) r.push(say(...NO_ANSWER));
  if (a.halal) r.push(say('В базе как халал отмечен только Friday (халал-фастфуд). Про остальные рестораны точно ответит оператор.', 'Базада тек Friday халал деп көрсетілген (халал фастфуд). Қалғандары туралы оператор нақты айтады.'));
  if (a.freeDelivery) r.push(say(`Доставка ${delivery.opens}–${delivery.closes} ежедневно: по городу и за город (Нур-Сити, Келешек, Заречный, пригород). Бесплатно по городу от ${money(CITY)}, за город от ${money(SUBURB)}. Если сумма меньше, курьер от ${money(COURIER)}, точную цену назовёт оператор.`,
    `Жеткізу күн сайын ${delivery.opens}–${delivery.closes}: қала ішінде және қала сыртына (Нұр-Сити, Келешек, Заречный). Қала ішінде ${moneyKk(CITY)}, қала сыртына ${moneyKk(SUBURB)} бастап тегін. Сома аз болса, курьер ${moneyKk(COURIER)}, нақты бағаны оператор айтады.`));
  if (a.hours) r.push(`${say('Часы работы:', 'Жұмыс уақыты:')}\n${each((n) => `${hoursText(n)}, ${servesNow(n, null, now) ? say('сейчас принимает заказы', 'қазір тапсырыс қабылдайды') : say('сейчас заказы не принимает', 'қазір тапсырыс қабылдамайды')}`)}`);
  if (a.address) r.push(`${say('Адреса:', 'Мекенжайлар:')}\n${each(where)}`);
  if (a.who) r.push(say('Я бот MK Family: подберу ресторан и блюда под ваш бюджет, соберу заказ и передам его оператору.', 'Мен MK Family ботымын: бюджетіңізге сай мейрамхана мен тағам таңдап, тапсырысты операторға жеткіземін.'));
  if (p.tongue) r.push(say('Пишите по-русски, по-казахски или вперемешку, я отвечу на языке сообщения.', 'Қазақша, орысша немесе аралас жаза беріңіз, хабарлама тілінде жауап беремін.'));
  if (a.kcal) r.push(say('Калорийности в меню нет.', 'Мәзірде калория көрсетілмеген.'));
  if (a.list && !one && !p.sections && !p.exclude.length && !p.people && !p.kind && !p.cuisine && !p.dishes.length && !p.budget) r.push(`${say('В группе MK Family 8 ресторанов:', 'MK Family тобында 8 мейрамхана бар:')}\n${restaurants.map((x) => `• ${x.name}: ${about(x.name, say)}`).join('\n')}\n\n${say('Что хочется и на сколько человек?', 'Не қалайсыз және неше адамға?')}`);
  return join(r);
}
