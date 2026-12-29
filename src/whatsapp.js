// WhatsApp: тестовый номер Meta (Cloud API), песочницы 360dialog и Twilio.
// Здесь только приём и отправка сообщений, сам диалог — в bot.js.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { hear } from './voice.js';

const ONLY_TEXT = 'Пока понимаю только текст. Напишите, что хотите поесть.\n\nӘзірге тек мәтінді түсінемін. Не жегіңіз келетінін жазыңыз.';
const FAILED = 'Не получилось ответить, напишите ещё раз.\n\nЖауап бере алмадым, қайта жазып көріңіз.';

/** Сравнение секретов за постоянное время. */
export function sameSecret(a, b) {
  const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? ''));
  return y.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

/** Подпись Twilio: адрес + параметры по алфавиту, HMAC-SHA1, base64. */
export const twilioSignature = (token, url, params) =>
  createHmac('sha1', token).update(url + Object.keys(params).sort().map((k) => k + params[k]).join('')).digest('base64');

/** Песочница 360dialog не подписывает запросы, поэтому адрес для неё секретный: код в нём выведен из ключа. */
export const sandboxPath = (key) => `/whatsapp/360dialog/${createHmac('sha256', key).update('webhook').digest('hex')}`;

/** Длинный ответ режем по абзацам. */
export function split(text, max) {
  const parts = [''];
  for (const p of text.split(/(?<=\n)/)) {
    if (parts.at(-1).length + p.length > max && parts.at(-1)) parts.push('');
    let rest = p;
    while (rest.length) {
      const room = max - parts.at(-1).length;
      if (!room) { parts.push(''); continue; }
      let n = Math.min(room, rest.length);
      if (max > 1 && n < rest.length && /[\uD800-\uDBFF]/.test(rest[n-1])) n--;
      if (!n) { parts.push(''); continue; }
      parts[parts.length - 1] += rest.slice(0, n); rest = rest.slice(n);
    }
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}

const metaValues = (body) => (body?.entry ?? []).flatMap((e) => e.changes ?? []).filter((c) => c.field === 'messages').map((c) => c.value);

/** Текст и голос из уведомления Meta. Песочница 360dialog присылает такие же, только без phoneId. */
export function metaMessages(body) {
  return metaValues(body).flatMap((value) =>
    (value?.messages ?? []).map((m) => ({
      id: m.id,
      phoneId: value.metadata?.phone_number_id,
      user: m.from_user_id ?? m.from, // у гостя с именем пользователя Meta не присылает номер
      to: m.from ? { to: m.from } : { recipient: m.from_user_id },
      text: m.text?.body ?? null, type: m.type,
      audioId: m.audio?.id ?? m.voice?.id,
    })));
}

/**
 * talk(user, text) возвращает ответ бота. Каждый обработчик возвращает { code, type, body }.
 * Канал без настроек выключен: неподписанные запросы не принимаем никогда.
 */
export function createWhatsApp(talk, env = process.env, send = fetch) {
  const { WA_TOKEN, WA_APP_SECRET, WA_VERIFY_TOKEN, D360_API_KEY, TWILIO_AUTH_TOKEN, TWILIO_ACCOUNT_SID } = env;
  const graph = env.WA_GRAPH_URL || 'https://graph.facebook.com/v27.0', d360 = env.D360_URL || 'https://waba-sandbox.360dialog.io/v1';
  const publicUrl = (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  const metaOn = !!(WA_TOKEN && WA_APP_SECRET && WA_VERIFY_TOKEN), twilioOn = !!(TWILIO_AUTH_TOKEN && publicUrl);
  const text = (code, body = '') => ({ code, type: 'text/plain', body });
  const off = text(503, 'Канал не настроен');

  // Номер гостя не храним: в диалогах и заказах только его необратимый код
  const hide = (secret, id) => `wa:${createHmac('sha256', secret).update(String(id)).digest('hex').slice(0, 16)}`;
  const answer = (user, message) => {
    if (!message?.trim()) return env.GROQ_API_KEY ? 'Пришлите текст или голосовое OGG/Opus.\nМәтін не OGG/Opus дауыстық хабарлама жіберіңіз.' : ONLY_TEXT;
    try { return talk(user, message); } catch { console.error('Ошибка диалога'); return FAILED; }
  };

  // Ограничиваем одновременные декодирования и расход квоты на одном экземпляре.
  let active = 0;
  async function reply(user, message, audio) {
    if (!audio || !env.GROQ_API_KEY) return answer(user, message);
    if (active >= 3) return 'Сейчас много голосовых. Напишите текстом или повторите позже.\nМәтінмен жазыңыз немесе кейінірек қайталаңыз.';
    active++;
    try {
      const result = await hear(audio, env, send);
      return result.reply ?? answer(user, result.text);
    } finally { active--; }
  }

  // Meta и Twilio могут прислать одно сообщение дважды: второй раз бот его не обрабатывает
  const seen = new Map();
  const remember = (id, value) => { seen.set(id, value); if (seen.size > 2000) seen.delete(seen.keys().next().value); };

  // Журнал для npm run wa:check: время Актобе, вид номера и коды Meta. Самих номеров и текстов здесь нет
  const events = [];
  const note = (what) => { events.push(`${new Date(Date.now() + 5 * 36e5).toISOString().slice(11, 19)} ${what}`); if (events.length > 30) events.shift(); };
  const fail = (what) => { note(what); console.error(`WhatsApp ${what}`); };

  async function deliver({ url, headers, tries }, to, body) {
    for (const part of split(body, 4000)) {
      for (let attempt = 1; ; attempt++) {
        const payload = JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...to, type: 'text', text: { body: part } });
        let problem;
        try {
          const r = await send(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: payload, signal: AbortSignal.timeout(10000) });
          if (r.ok) { note('принял ответ'); break; }
          const { error } = await r.json().catch(() => ({}));
          problem = `код ${error?.code ?? r.status}`;
          // 131030 бывает только у тестового номера: его список получателей хранит +7 701… как 7 8 701…, а сверяет Meta дословно
          if (tries > 1 && error?.code === 131030 && /^7\d{10}$/.test(to.to)) { note('не нашёл номер в списке получателей, повторяю с восьмёркой'); to = { to: `78${to.to.slice(1)}` }; continue; }
          if (r.status < 500) attempt = tries; // ошибка в настройках, повтор не поможет
        } catch { problem = 'сеть или таймаут'; }
        if (attempt >= tries) { fail(`не принял ответ, ${problem}`); return; }
      }
    }
  }
  async function deliverTwilio(params, media, body) {
    for (const part of split(body, 1500)) {
      const r = await send(media.accountUrl + '/Messages.json', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { Authorization: media.auth },
        body: new URLSearchParams({ From: params.To, To: params.From, Body: part }),
      });
      if (!r.ok) throw Error('Twilio ' + r.status);
    }
  }

  const queue = new Map(); // и распознавание, и изменение корзины идут в порядке получения
  const enqueue = (user, job) => {
    const next = (queue.get(user) ?? Promise.resolve()).then(job)
      .catch(() => console.error('Не удалось отправить ответ WhatsApp'))
      .finally(() => { if (queue.get(user) === next) queue.delete(user); });
    queue.set(user, next);
    return next;
  };

  /** Уведомление Meta или 360dialog. Сразу отвечаем 200, а job отправляет сообщение гостю отдельным запросом. */
  function accept(raw, job) {
    let body;
    try { body = JSON.parse(raw); } catch { return text(400, 'Некорректный запрос'); }
    for (const { status, errors } of metaValues(body).flatMap((v) => v?.statuses ?? [])) {
      if (status === 'failed') fail(`не доставил ответ, код ${errors?.[0]?.code}`); else note(`ответ: ${status}`);
    }
    for (const m of metaMessages(body)) {
      if (!m.id || !m.user || seen.has(m.id) || /^(?:reaction|system)$/.test(m.type)) continue; // «👍» под сообщением и смена номера — не вопрос гостя
      remember(m.id, true);
      note(`прислал сообщение, ${m.to.to ? `номер ${m.to.to.slice(0, 2)}…, цифр ${m.to.to.length}` : 'номер скрыт'}`);
      job(m);
    }
    return text(200);
  }

  return {
    metaOn, twilioOn, sandboxOn: !!D360_API_KEY, publicUrl,
    idle: () => Promise.all(queue.values()),

    /** Meta проверяет адрес один раз при настройке, а npm run wa:check читает журнал. */
    metaVerify(query) {
      if (!metaOn) return off;
      const mode = query.get('hub.mode');
      if (!['subscribe', 'log'].includes(mode) || !sameSecret(query.get('hub.verify_token'), WA_VERIFY_TOKEN)) return text(403, 'Неверный проверочный код');
      return text(200, mode === 'log' ? events.join('\n') : query.get('hub.challenge') ?? '');
    },

    meta(raw, signature) {
      if (!metaOn) return off;
      if (!sameSecret(signature, `sha256=${createHmac('sha256', WA_APP_SECRET).update(raw).digest('hex')}`)) return text(403, 'Неверная подпись');
      return accept(raw, (m) => {
        if (!m.phoneId) return;
        const user = hide(WA_APP_SECRET, m.user), auth = `Bearer ${WA_TOKEN}`, api = { url: `${graph}/${encodeURIComponent(m.phoneId)}/messages`, headers: { Authorization: auth }, tries: 2 };
        const audio = m.audioId && { provider: 'meta', id: m.audioId, phoneId: m.phoneId, graph, auth };
        enqueue(user, async () => deliver(api, m.to, await reply(user, m.text, audio)));
      });
    },

    /** Песочница 360dialog даёт всего 25 запросов, поэтому ответ не повторяем. Голос она не отдаёт. Без raw показываем журнал. */
    sandbox(path, raw) {
      if (!D360_API_KEY) return off;
      if (!sameSecret(path, sandboxPath(D360_API_KEY))) return text(403, 'Неверный адрес');
      if (!raw) return text(200, events.join('\n'));
      const api = { url: `${d360}/messages`, headers: { 'D360-API-KEY': D360_API_KEY }, tries: 1 };
      return accept(raw, (m) => {
        const user = hide(D360_API_KEY, m.user);
        enqueue(user, () => deliver(api, m.to, m.text?.trim() ? answer(user, m.text) : ONLY_TEXT));
      });
    },

    /** Текст — обычный TwiML. Голос и следующие за ним реплики — через REST после быстрого подтверждения. */
    twilio(raw, signature, path) {
      if (!twilioOn) return off;
      const params = Object.fromEntries(new URLSearchParams(raw.toString('utf8')));
      if (!sameSecret(signature, twilioSignature(TWILIO_AUTH_TOKEN, publicUrl + path, params))) return text(403, 'Неверная подпись');
      if (!params.From || !params.MessageSid) return text(400, 'Некорректный запрос');
      if (!seen.has(params.MessageSid)) {
        const user = hide(TWILIO_AUTH_TOKEN, params.From);
        const voice = params.MediaUrl0 && /^(audio\/|application\/ogg)/i.test(params.MediaContentType0);
        if ((voice && env.GROQ_API_KEY) || queue.has(user)) {
          if (!TWILIO_ACCOUNT_SID || params.AccountSid !== TWILIO_ACCOUNT_SID || !params.To) {
            remember(params.MessageSid, ONLY_TEXT);
          } else {
            const media = {
              provider: 'twilio', id: params.MessageSid, url: params.MediaUrl0,
              accountUrl: 'https://api.twilio.com/2010-04-01/Accounts/' + TWILIO_ACCOUNT_SID,
              auth: 'Basic ' + Buffer.from(TWILIO_ACCOUNT_SID + ':' + TWILIO_AUTH_TOKEN).toString('base64'),
            };
            remember(params.MessageSid, '');
            enqueue(user, async () => deliverTwilio(params, media, await reply(user, params.Body, voice && media)));
          }
        } else remember(params.MessageSid, answer(user, params.Body));
      }
      const xml = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
      const messages = split(seen.get(params.MessageSid), 1500).map((p) => `<Message>${xml(p)}</Message>`).join('');
      return { code: 200, type: 'text/xml', body: `<?xml version="1.0" encoding="UTF-8"?><Response>${messages}</Response>` };
    },
  };
}
