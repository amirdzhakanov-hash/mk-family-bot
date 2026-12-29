// Локальный классификатор вопросов RU/KK. Обучающая выборка не содержит сообщений гостей.
import { byId, delivery, menu } from './db.js';
import { detectLang, money, norm, quote } from './text.js';
import { anonymous, cyrillic, parse } from './parse.js';
import { allowed, refused, sum } from './pick.js';
import { takes } from './time.js';

const examples = {
  warm: ['хочется согреться', 'чем можно согреться', 'замёрз хочу горячего', 'чем отогреться с мороза', 'что-нибудь согревающее', 'тоңып қалдым', 'тоңдым ыстық бірдеңе', 'жылынғым келеді', 'суықта не жесем жылы боламын', 'үсіп қалдым ыстық тамақ', 'жылы нәрсемен жылытып жіберіңізші'],
  cool: ['хочется освежиться', 'чем освежиться в жару', 'утолить жажду', 'пить хочется сил нет', 'жажда замучила', 'шөлдеп кеттім', 'қатты шөлдеп тұрмын', 'шөлімді басатын бірдеңе', 'шөлдедім не ішсем болады', 'салқын сусын ішкім келеді'],
  road: ['перекусить на ходу', 'что удобно есть руками', 'перекус в дорогу', 'что можно съесть без приборов', 'перекус без вилки и ножа', 'жолда жейтін', 'жолға тіскебасар', 'жолда жеп кетуге', 'қолмен жейтін бірдеңе'],
  tea: ['чего-нибудь сладкого к чаю', 'что взять к чаю', 'что-нибудь к чаю', 'с чем попить чай', 'вкусняшку к чаёчку', 'душа просит сладкого', 'под кофе что-нибудь сладенькое', 'шайға тәтті нәрсе', 'шаймен не жесем', 'тәтті жегім келіп тұр'],
  coffee: ['глаза слипаются', 'что поможет взбодриться', 'чем бы взбодриться', 'проснуться бы', 'клонит в сон', 'ұйқым келіп тұр', 'ұйқымды ашатын сусын', 'сергіп алғым келеді'],
  gap: ['добрать до бесплатной доставки', 'сколько докинуть до бесплатки', 'много не хватает до бесплатного курьера', 'сколько добавить чтобы не платить за доставку', 'қанша қосу керек чтобы за доставку не платить', 'тегін жеткізуге қанша жетпейді', 'қанша қоссам жеткізу тегін болады', 'доставка тегін болу үшін'],
  split: ['если делить поровну', 'поделим счёт', 'подели чек', 'раздели счёт', 'раздели на троих', 'подели на троих', 'раздели на двоих', 'подели на двоих',
    'если поделить на двоих', 'раздели с доставкой', 'разделить пополам', 'если поделим пополам', 'раскидать на всех', 'по сколько с носа',
    'сколько с каждого', 'по сколько на троих', 'сколько скидываться каждому', 'әр адамнан қанша', 'тең бөлсек', 'әрқайсымыз қаншадан төлейміз', 'адам басына қаншадан'],
  bill: ['во сколько всё встанет', 'сколько набежало', 'что в итоге набрали', 'что у нас в пакете', 'напомни что выбрали', 'сколько натикало', 'бәрі қанша болды', 'не жинадық', 'қанша болып тұр', 'қаншаға шықты'],
  costly: ['что дороже всего в корзине', 'что больше всего бьёт по карману', 'что съедает больше всего бюджета', 'самая дорогая позиция в чеке', 'ең қымбат қайсысы', 'қайсысына көп ақша кетеді', 'себетте ең қымбаты не'],
  other: ['что ещё', 'что есть', 'что можно взять', 'что-нибудь', 'я хочу', 'во сколько', 'сколько с меня', 'на троих', 'на двоих', 'всё', 'пакет', 'с пакетом', 'мне без приборов', 'какая доставка', 'с доставкой', 'бесплатно', 'қанша тұрады', 'басқа бірдеңе', 'бірдеңе жегім келеді'],
};

// TF-IDF по тройкам букв. Близкие формы и опечатки сохраняют часть общих признаков.
const grams = text => new Set(norm(text).split(/[^а-я]+/).filter(w => w.length >= 3)
  .flatMap(w => Array.from({ length: w.length }, (_, i) => (' ' + w + ' ').slice(i, i + 3))));
const samples = Object.entries(examples).flatMap(([label, lines]) => lines.map(line => ({ label, features: grams(line) })));
const df = new Map();
for (const { features } of samples) for (const g of features) df.set(g, (df.get(g) ?? 0) + 1);
const idf = n => (1 + Math.log((samples.length + 1) / (1 + n))) ** 2;
const weights = new Map([...df].map(([g, n]) => [g, idf(n)]));
const weight = g => weights.get(g) ?? idf(0);
const length = features => Math.sqrt([...features].reduce((n, g) => n + weight(g), 0));
for (const x of samples) x.length = length(x.features);

function classify(text) {
  const query = grams(text), size = length(query);
  if (!size) return;
  const scores = new Map();
  for (const x of samples) {
    let dot = 0;
    for (const g of x.features) if (query.has(g)) dot += weight(g);
    const score = dot / (size * x.length);
    scores.set(x.label, Math.max(scores.get(x.label) ?? 0, score));
  }
  const [[best, score], [, next]] = [...scores].sort((a, b) => b[1] - a[1]);
  // При слабом совпадении или двух близких ответах оставляем исходный разбор.
  if (best !== 'other' && score >= 0.43 && score - next >= 0.08) return best;
}
const choices = {
  warm: ['Супы, чтобы согреться', 'Сорпалар жылынуға көмектеседі', x => x.role === 'soup' && !/окрошк|холодн/.test(x.key)],
  cool: ['Из прохладительных напитков могу предложить', 'Шөлді басуға мына сусындар бар', x => x.role === 'drink' && /лимонад|морс|айран|компот|мохито/.test(x.key)],
  road: ['В дорогу удобно взять', 'Жолға алуға ыңғайлы тағамдар', x => x.role === 'main' && /сэндвич|бургер|дурум|донер/.test(x.key) && !/бокс/.test(x.key)],
  tea: ['К чаю подойдут', 'Шайға мына тәттілер жарасады', x => x.role === 'dessert' && /торт|пахлав|пирожн|чизкейк/.test(x.key)],
  coffee: ['Из кофейных напитков есть', 'Мына кофе түрлері бар', x => x.role === 'drink' && /американо|капучино|латте/.test(x.key)],
};

/** Возвращает подсказку или пропускает реплику в обычный диалог без изменений. */
export function advice(s, text, now) {
  if (!text || text.length > 200 || (s.pending && !['collect', 'offer'].includes(s.pending)) || s.last || s.order.allergy?.length) return;
  const raw = cyrillic(text.trim()), intent = classify(raw);
  if (!intent) return;
  if (anonymous(raw) !== raw) return;
  const lang = detectLang(raw) ?? (/шаймен|жолда|жинадык|жесем/.test(norm(raw)) ? 'kk' : s.lang);
  const say = (ru, kk) => lang === 'kk' ? kk : ru;
  // «Үйге келе жатып» — «по пути домой». Отдельная просьба о доставке останется в тексте.
  const request = raw.replace(/^[үу]йге (?:[қк]айтып )?(?:келе|бара) жатып[,\s]+/iu, '');
  const p = parse(request, now, s.pending, lang);
  // Сравнение показанных вариантов и просьба добрать до порога требуют продолжения обычного диалога.
  if (p.ask.top && s.others?.length && !/корзин|заказ|чек|себет|тапсырыс/.test(p.text)) return;
  if (intent === 'gap' && p.ask.freeDelivery && !/сколько|не хватает|остал|далеко|канша|жетпей/.test(p.text)) return;
  // Короткий запрос, для которого основной разбор уже подобрал кофе или десерт.
  if (p.treat && !p.asking && !p.dishes.length && !s.want.avoid?.length &&
      (p.kind === 'coffee' ? p.text.split(' ').length <= 3 : /взять|заказать|беру|дайте/.test(p.text))) return;
  // Когда основной разбор уже нашёл доли, он сам применит явные правки к заказу перед расчётом.
  if (p.share !== undefined && !p.people && (!p.shareWay || p.refused.length || p.add)) return;
  if (p.cancel || p.allergy || p.healthy || p.operator || p.sure || p.yes || p.change || p.swap || p.address || p.time || p.pay || p.tongue ||
      p.ask.halal || p.ask.privacy || p.ask.kcal || p.ask.payment || p.ask.recipe || p.ask.wait || p.ask.cancel || p.ask.hours ||
      (p.ask.list && !(intent === 'tea' && p.kind === 'dessert')) ||
      p.mode === 'pickup' || p.freeOnly || p.exclude.length || p.spicy !== undefined || p.unsweet ||
      (/\d/.test(raw) && !p.budget && !(intent === 'split' && (p.share || p.people)))) return;
  // Число плательщиков в одной фразе с правкой легко принять за количество порций.
  if (s.cart && intent === 'split' && p.people && (p.refused.length || p.add || p.notes.length)) {
    return say('Корзину не менял. Напишите отдельно, что изменить в заказе, а затем на сколько человек разделить счёт.',
      'Себет өзгерген жоқ. Алдымен тапсырыста нені өзгерту керегін, кейін есепті неше адамға бөлу керегін бөлек жазыңыз.');
  }
  // «Кофе» и «что попить?» похожи на «под кофе что-нибудь» и «с чем попить чай», но сладкого к чаю не просят.
  if (intent === 'tea' && !/(?<![а-я])(?:к|ко|под|с|для) |сладк|вкусн|татти|ша[йи](?:га|мен)|кофе(?:ге|мен)/.test(p.text)) return;
  // «Не жинадық?» и «не выспался» не означают отказ от заказа.
  const notRefusal = (intent === 'bill' && /^не жинадык[?!. ]*$/.test(p.text)) ||
    (intent === 'coffee' && !s.pending && /^не выспал[а-я]+[,.!]/.test(p.text));
  if ((p.no && !notRefusal) || p.refused.length || p.notes.length ||
      /оформ|положи|отмен|удал|убер|убра|замен|скидк|забудь|подтвер|аллерг|диабет|непереносим|нельзя|бас тарт|болмай|келмей|емес|ауыстыр|алып таста|женилдик/.test(p.text) ||
      /(?<![а-я])(?:не (?:на |хочу|надо|нуж|буду|люблю|могу|ем|дели|раздел)|без (?!вилки|приборов)|кроме |нет |жок)/.test(p.text)) return;
  const reply = answer(s, intent, p, now, say);
  if (!reply) return;
  delete s.estimate; // подсказка тоже завершает ожидание ответа на прошлый расчёт
  const greeting = s.greeted ? '' : say('Здравствуйте!', 'Сәлеметсіз бе!') + '\n\n';
  s.lang = lang;
  s.greeted = true;
  return greeting + reply;
}

function answer(s, intent, p, now, say) {
  if (choices[intent]) {
    if (p.warm === 'hot' && p.sections?.includes('drink')) return; // «попить горячего» — в меню горячих напитков
    if (s.cart || s.want.cuisine || s.want.some?.length || s.want.people > 1 || p.mode || p.discount || p.people || p.cuisine || p.add || p.also ||
        p.perPerson || p.family || p.some.length || (p.budget && s.want.perPerson)) return;
    for (const d of p.dishes) {
      if (intent === 'tea' && (/^(чай|шай|напиток)$/.test(d.head) || d.label === 'кофе')) continue;
      if (intent === 'coffee' && d.head === 'напиток') continue;
      if (d.head) return;
    }
    const [ru, kk, matches] = choices[intent], rest = p.rest ?? s.want.rest ?? s.look;
    const cap = Math.min(p.budget ?? Infinity, s.want.budget ?? Infinity);
    const suggestions = menu.filter(x => (!rest || x.rest === rest) && x.price <= cap && matches(x) &&
      allowed(x, s.want) && !refused(x, s.want) && takes(x.rest, s.order.mode, s.want, now)).sort((a, b) => a.price - b.price).slice(0, 2);
    if (!suggestions.length) return;
    const options = suggestions.map((x, i) => `${i + 1}. ${quote(x.name)} — ${money(x.price)} (${x.rest})`);
    // Номер варианта разбирает штатный обработчик choose в bot.js.
    if (p.budget) s.want.budget = cap;
    if (p.strict) s.want.strict = true;
    if (p.done) s.upsold = true;
    Object.assign(s, { pending: 'choose', options: suggestions.map(x => x.id), along: [], many: null });
    return [say(ru, kk), ...options, say('Напишите номер или название.', 'Нөмірін немесе атауын жазыңыз.')].join('\n');
  }
  if (!s.cart?.items.length || p.budget || p.rest || p.cuisine || p.done || (p.people && intent !== 'split') ||
      (intent !== 'gap' && (p.discount || p.add || p.also || (p.mode && intent !== 'split'))) ||
      p.dishes.some(d => d.head && !(intent === 'gap' && d.head === 'кос') &&
        !(['costly', 'bill'].includes(intent) && /^(корзин|алган)$/.test(d.head)))) return;
  const lines = s.cart.items.map(({ id, qty }) => ({ x: byId.get(id), qty }));
  const total = sum(lines);
  const subtotal = say(`Сумма блюд — ${money(total)}.`, `Тағамдар сомасы — ${money(total)}.`);
  const zone = p.zone ?? s.order.zone;
  const city = delivery.free_from_city_kzt, suburb = delivery.free_from_suburb_kzt;
  const byZone = format => [subtotal, zone !== 'suburb' && format(say('По городу', 'Қала ішінде'), city),
    zone !== 'city' && format(say('За город', 'Қала сыртына'), suburb)].filter(Boolean).join('\n');
  if (intent === 'gap') {
    return byZone((place, limit) => limit <= total
      ? say(`${place} доставка уже бесплатная.`, `${place} жеткізу тегін.`)
      : say(`${place} до бесплатной доставки не хватает ${money(limit - total)}.`, `${place} тегін жеткізуге ${money(limit - total)} жетпейді.`));
  }
  if (intent === 'split') {
    if (p.shareWay && !p.people && total < city) return;
    const n = p.share || p.people || (/пополам/.test(p.text) ? 2 : s.want.people);
    if (!n || n < 2) return subtotal + ' ' + say('Уточните, например «раздели на троих».', 'Мысалы, «үш адамға тең бөлсек» деп жазыңыз.');
    const part = money(Math.ceil(total / n));
    if (p.shareWay || p.mode === 'delivery' || s.order.mode === 'delivery' || /с учетом (?:курьера|доставки)/.test(p.text)) {
      const fee = delivery.courier_from_kzt, paid = money(Math.ceil((total + fee) / n));
      const share = (place, limit) => total >= limit
        ? say(`${place} доставка бесплатная, примерно по ${part}.`, `${place} жеткізу тегін, әр адамға шамамен ${part}.`)
        : say(`${place} курьер от ${money(fee)}, с ним примерно от ${paid} с каждого. Точную цену уточнит оператор.`,
          `${place} жеткізу ақысы кемінде ${money(fee)}. Әр адамға шамамен ${paid} немесе одан көп шығады. Нақты бағасын оператор айтады.`);
      if (!zone && (total >= city) === (total >= suburb)) {
        return subtotal + ' ' + share(say('В обеих зонах', 'Екі аймақта да'), city);
      }
      return byZone(share);
    }
    return subtotal + ' ' + say(`Если разделить на ${n}, получится примерно по ${part} с каждого без доставки.`,
      `${n} адамға тең бөлсек, жеткізуді қоспағанда әр адамға шамамен ${part} шығады.`);
  }
  const line = ({ x, qty }) => `${qty} × ${quote(x.name)} — ${money(x.price * qty)}`;
  if (intent === 'costly') {
    if (/карман|бюджет|акша|с учетом количества/.test(p.text)) {
      return say('Больше всего в сумме', 'Жалпы сомасы ең жоғары') + '\n' +
        line(lines.sort((a, b) => b.x.price * b.qty - a.x.price * a.qty)[0]);
    }
    // Команда «убери самое дорогое» в основном диалоге сравнивает цену за порцию.
    const [{ x }] = lines.sort((a, b) => b.x.price - a.x.price);
    return say('Дороже всего за порцию', 'Бір порциясы ең қымбат') + ` — ${quote(x.name)}, ${money(x.price)}.`;
  }
  return [...lines.map(line), subtotal].join('\n');
}
