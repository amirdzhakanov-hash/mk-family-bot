// Гость поправил себя в одном сообщении: «хочу плов, ой нет, лучше лагман», «к 19:00, хотя нет, к 20:00», «убери колу, передумал».
// Верно последнее: убираем из сообщения то, от чего гость отказался. Дальше его разбирают как обычное. Пустая строка: отказался от всего.
import { plain } from './db.js';
import { norm, stem } from './text.js';

const WEAK = 'извин(?:ите|и|яюсь)|прости(?:те)?|кеш[іи]р[іи][ңн][іи]з|то\\s+есть|я[ғг]ни'; // сами по себе это не отказ: исправляют только время, адрес и другие поля
const SEP = '[\\s,.…!–-]', NO = 'нет|жо[кқ]', LEFT = 'передумал[аи]?(?!\\s+[а-я]+ть)';
const SLIP = new RegExp(`(?:${SEP}+(?:но|а|я|мы|${NO}))*${SEP}+(?:ой(?:бай)?|упс|хотя(?!\\s+бы)|(?<!не\\s)${LEFT}|точнее|вернее|ошиб(?:ся|лась|лись)|оговорил(?:ся|ась)|[қк]ателест[а-яі]*|${WEAK})(?:${SEP}+(?:${NO}|не то|не так|ладно|я|мы|${LEFT}))*(?=${SEP}|$)|[,.…!]\\s*(?:(?:а|ну|э+м?)\\s+)?(?:${NO})(?:[\\s,-]+(?:${NO}))*\\s*[,.…!]|${SEP}+(?:${NO})(?=\\s+(?:лучше|давай))`, 'i');
const START = new RegExp(`^(?:(?:${NO}|ой|я|мы|извините|простите)${SEP}+)*передумал[аи]?${SEP}+`, 'i');
const CLAUSE = /([,;!\n]+\s*(?!\s*а\s)|(?<!(?:^|[\s,])(?:ул|пр|просп|мкр|кв|д|пер|г))\.\s+|\s+(?:и|плюс|және|жане)\s+)/i;
const TAKE_BACK = /^(?:(?:все|ничего|пока|уже|это|его|ее|их|лучше|давай(?:те)?|пожалуйста) )*(?:не (?:надо|нужн[а-я]*|стоит|буд[а-я]*|хочу)(?: [а-я]+ть)?|остав[а-я]*(?: как (?:есть|было))?|пусть (?:буд[а-я]*|остан[а-я]*|остает?ся)|надо|нужн[а-я]*|калсын|калдыр[а-я]*|керек(?: емес)?|не (?:убира|удаля|меня|добавля|трога|клад)[а-я]*)?(?: пожалуйста)?[ .!]*$/;
const FIELDS = ['time', 'mode', 'zone', 'pay', 'address', 'people', 'budget', 'spicy'], DRINK = /(?<![а-я])(?:кол[аыуо]|кока|фант|спрайт|айран|сок|чай|чая|шай|кофе|латте|лимонад|морс|компот|вод[аыу]|су(?![а-я])|напит|сусын)/;
const VERB = /(?<![а-я])(?:хочу|хотим|дай|закаж|добав|убер|убра|удал|замен|помен|возьм|кос(?![а-я]{4})|алып|ауыстыр|бер[иш])/, MORE = /^(?:и|еще|плюс|тоже|также|тагы|жане)(?![а-я])|(?<![а-я])(?:тоже|также)(?![а-я])/;
const LOOSE = /(?:^|\s)(?:(?:к|ко|в|во|на|до|по|за|с|от|около|нас|сағат|сагат)\s*)+$/i, some = (v) => v !== undefined && v !== null;
const PART = /^(?:(?:лучше|давайте?) )?(кв|под|эт|дом|корп|п[әа]тер)/i;

const lines = (p) => (p.swap ? p.dishes : [...p.dishes, ...p.refused]).filter((d) => d.head);
const active = ({ p }) => lines(p).length > 0 || p.swap || p.keep || p.remove || p.add || p.take || p.leave;

/** read разбирает кусок сообщения, isDish узнаёт слово-блюдо. */
export function corrected(raw, read, isDish, pending, left = 3) { // left: поправок в одном сообщении бывает немного, а разбор каждой стоит времени
  const begin = raw.match(START);
  if (begin) { // «передумал, колу не убирай» — правка, а не отмена заказа; «передумал, не надо» — отмена
    const rest = raw.slice(begin[0].length), q = read(rest), anew = q.dishes.length || q.cuisine || q.kind || q.people || q.budget;
    return !anew && !q.cancel && (q.refused.length || q.keep || q.kept || q.notes.length || q.exclude.length || FIELDS.some((k) => some(q[k]))) && !TAKE_BACK.test(norm(rest)) ? rest : raw;
  }
  const m = left && raw.match(SLIP); if (!m || !m.index) return raw;
  const cut = (s) => s.split(CLAUSE).reduce((list, x, i) => { if (i % 2) list.push({ sep: x }); else Object.assign(list.at(-1), { text: x, p: read(x) }); return list; }, [{ sep: '' }]);
  const said = cut(raw.slice(0, m.index)), after = raw.slice(m.index + m[0].length).replace(new RegExp(`^${SEP}+`), ''), next = after.search(SLIP);
  const now = cut(next > 0 ? after.slice(0, next) : after), [{ text: fix, p: q }] = now, short = norm(fix), word = norm(m[0]), sure = /нет|жок|передумал|ладно|не то(?! )|не так|точнее|вернее|ошиб|оговор|кателест/.test(word);
  const join = (list) => list.filter((c) => c.text).map((c, i) => (i ? c.sep : '') + c.text).join('');
  const done = (list, rest = now.slice(1)) => { // остаток исправляем так же: поправок может быть несколько
    const tail = join(rest) + (next > 0 ? after.slice(next) : ''), text = [join(list), tail].filter(Boolean).join(', ');
    return corrected(text, read, isDish, pending, left - 1);
  };
  const last = (test) => said.findLastIndex(test), words = (s) => norm(s).match(/[а-яa-z]+|\d+/g) ?? [], food = (w) => /[а-я]/.test(w) && isDish(w);
  if (q.cancel) return raw;

  // «К 19:00, ой, к 20:00», «самовывоз, хотя нет, доставка»: прежнее значение поля убираем
  const has = (p, k) => (k === 'time' && some(q.time.at) ? some(p.time?.at) : some(p[k])); // «завтра в 12, ой, в 13»: день остаётся
  const fields = FIELDS.filter((k) => some(q[k]) && !(k === 'mode' && q.address) && said.some((c) => has(c.p, k)));
  if (fields.length) {
    for (const k of fields) for (const c of said) {
      if (!has(read(c.text), k)) continue;
      const all = c.text.replace(/(\d) (?=[05]00(?!\d))/g, '$1').split(' '); let n = 1; while (n < all.length && !has(read(all.slice(0, n).join(' ')), k)) n++; // «Абая 10 к 19:00»: адрес остаётся
      const rest = [all.slice(0, n - 1).join(' ').replace(LOOSE, ''), ...all.slice(n)].filter(Boolean).join(' '), p = read(rest);
      c.text = active({ p }) || FIELDS.some((f) => some(p[f])) ? rest : '';
    }
    return done(said, now);
  }
  if (pending === 'address' && /\d/.test(fix) && !q.dishes.some((d) => d.head) && said.some((c) => /\d/.test(c.text))) { // «Абая 10, ой нет, Абая 12», «…, ой, 12», «…кв 5, ой, кв 6»
    const part = fix.match(PART)?.[1], i = last((c) => (part ? c.text.toLowerCase().includes(part.toLowerCase()) : /\d/.test(c.text)));
    if (i < 0) return raw;
    if (part) said[i].text = said[i].text.replace(new RegExp(`${part}\\S*\\s*\\d+\\S*`, 'i'), fix);
    else if (/[а-яё]{3,}/i.test(fix)) { for (const c of said) if (/\d/.test(c.text)) c.text = ''; return done(said, now); }
    else said[i].text = said[i].text.replace(/\d+\S*(?=\D*$)/, fix);
    return done(said);
  }

  const named = words(fix).filter(food).map(stem), shares = (c) => words(c.text).some((w) => food(w) && named.includes(stem(w)));
  const isNum = (w) => /^(?:\d{1,2}|один|одн(?:у|а|о|ого|ой)|бир)$/.test(plain(w));
  if (!sure && new RegExp(`(?:${WEAK.replaceAll('\\s+', ' ')})$`).test(word) && last(shares) < 0 && !isNum(short)) return raw; // «донер, извините, есть плов?», но «два плова, то есть три»
  if (named.length && isNum(words(said.at(-1).text).join(' ') || 'x')) { said.at(-1).text = ''; return done(said, now); } // «два донера и одну, нет, две колы»: оборвано только «одну»
  /** Меняет блюдо в куске на другое, пустая строка — убирает. Число порций остаётся, если новое не названо. */
  const put = (c, line, text, qty) => {
    const all = c.text.split(' '), label = words(line.label).map(stem), at = all.map((w) => label.includes(stem(words(w)[0] ?? ''))), from = at.indexOf(true), to = at.lastIndexOf(true); if (from < 0) return false;
    const number = isNum(all[from - 1] ?? 'x') ? from - 1 : from;
    c.text = [...all.slice(0, qty || !text ? number : from), ...(qty ? [qty] : []), ...(text ? [text] : []), ...all.slice(to + 1)].join(' '); return true;
  };
  const drop = (i) => { // «убери колу и фанту, ой, колу оставь»: команда относится и к фанте
    const c = said[i], list = lines(c.p), line = list.find((d) => words(d.label).some((w) => named.includes(stem(w)))) ?? list.at(-1), follower = said[i + 1];
    if (list.length > 1 && line) return put(c, line, '');
    const verb = c.text.match(/^(?:.*?(?:хочу|хотим|дай|закаж|добав|убер|убра|удал|возьм)[а-я]*)(?= )/i)?.[0];
    if (verb && follower && lines(follower.p).length && !VERB.test(norm(follower.text))) follower.text = `${verb} ${follower.text}`;
    c.text = ''; return true;
  };

  if (!named.length) {
    const count = q.count ?? q.leave?.n ?? (isNum(short.replace(/^(?:лучше|давай(?:те)?|тогда|пусть(?: будет)?) /, '')) ? q.people : undefined);
    if (count !== undefined) { // «2 донера, ой, 3», «убери колу, ой, оставь одну»
      const i = last((c) => lines(c.p).length); if (i < 0) return raw;
      const line = lines(said[i].p).at(-1); if (q.leave) said[i].text = `оставь ${count} ${line.label}`; else if (!put(said[i], line, line.label, count)) return raw;
      return done(said);
    }
    if (!TAKE_BACK.test(short)) return raw;
    const i = last(active); return i < 0 || !drop(i) ? raw : done(said);
  }
  const i = last(shares), kept = (q.keep || q.kept) && !q.dishes.length, fresh = q.dishes.filter((d) => d.head), old = q.refused.filter((d) => d.head);
  const both = `${join(said)}, ${after}`; // поправка о другом: выполняем и то и другое
  if (kept || (!fresh.length && old.length)) { // «убери колу, передумал, оставь колу», «добавь колу, хотя нет, колу не надо»
    if (i < 0) return /передумал/.test(word) ? both : raw;
    const removal = said[i].p.refused.length && !said[i].p.swap && !said[i].p.dishes.length;
    return kept === !!removal || said[i].p.swap ? (drop(i) ? done(said) : raw) : /передумал/.test(word) ? both : raw;
  }
  if (!fresh.length || MORE.test(short) || (!sure && !/^(?:лучше|давай|тогда|пусть|все же|все таки|не |вместо)/.test(short) && /хотя/.test(word))) return raw;
  const text = fresh.map((d) => d.label).join(' и '), [{ qty }] = fresh;
  let to = i;
  if (to < 0 || !old.length) { const drink = DRINK.test(norm(fix)); to = to >= 0 ? to : last((c) => lines(c.p).length && DRINK.test(norm(c.text)) === drink); if (to < 0) to = last((c) => lines(c.p).length); }
  if (to < 0) return /передумал/.test(word) ? both : raw;
  const c = said[to], removal = !c.p.dishes.length;
  if (VERB.test(short) && !old.length) { // «убери колу, ой нет, добавь айран»: своя команда
    const off = /(?<![а-я])(?:убер|убра|удал|алып)/.test(short);
    if (!sure || (removal !== off && !/нет|жок/.test(word))) return /передумал/.test(word) ? both : raw;
    return drop(to) ? done(said, now) : raw;
  }
  if (/(?<![а-я])(?:только|лишь|тек)(?![а-я])/.test(short)) said.forEach((x, k) => { if (k !== to && lines(x.p).length) { if (k < to && !VERB.test(norm(c.text))) c.text = `${x.text.match(/^\S+(?= )/)?.[0] ?? ''} ${c.text}`.trim(); x.text = ''; } }); // «…, нет, только колу»
  return put(c, lines(c.p).at(-1), text, qty) ? done(said) : raw;
}
