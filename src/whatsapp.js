// WhatsApp: тестовый номер Meta (Cloud API) и песочница Twilio.
// Здесь только приём и отправка сообщений, сам диалог — в bot.js.
import { createHmac, timingSafeEqual } from 'node:crypto';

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

/** Длинный ответ режем по абзацам. */
export function split(text, max) {
  const parts = [''];
  for (const p of text.split(/(?<=\n)/)) {
    if (parts.at(-1).length + p.length > max && parts.at(-1)) parts.push('');
    parts[parts.length - 1] += p.slice(0, max);
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Текстовые сообщения из уведомления Meta. Отчёты о доставке (statuses) пропускаем. */
export function metaMessages(body) {
  return (body?.entry ?? []).flatMap((e) => e.changes ?? []).filter((c) => c.field === 'messages').flatMap(({ value }) =>
    (value?.messages ?? []).map((m) => ({
      id: m.id,
      phoneId: value.metadata?.phone_number_id,
      user: m.from_user_id ?? m.from, // у гостя с именем пользователя Meta не присылает номер
      to: m.from ? { to: m.from } : { recipient: m.from_user_id },
      text: m.text?.body ?? null,
    })));
}

/**
 * talk(user, text) возвращает ответ бота. Каждый обработчик возвращает { code, type, body }.
 * Канал без настроек выключен: неподписанные запросы не принимаем никогда.
 */
export function createWhatsApp(talk, env = process.env, send = fetch) {
  const { WA_TOKEN, WA_APP_SECRET, WA_VERIFY_TOKEN, TWILIO_AUTH_TOKEN } = env;
  const graph = env.WA_GRAPH_URL || 'https://graph.facebook.com/v27.0';
  const publicUrl = (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  const metaOn = !!(WA_TOKEN && WA_APP_SECRET && WA_VERIFY_TOKEN), twilioOn = !!(TWILIO_AUTH_TOKEN && publicUrl);
  const text = (code, body = '') => ({ code, type: 'text/plain', body });
  const off = text(503, 'Канал не настроен');

  // Номер гостя не храним: в диалогах и заказах только его необратимый код
  const hide = (secret, id) => `wa:${createHmac('sha256', secret).update(String(id)).digest('hex').slice(0, 16)}`;
  const answer = (user, message) => {
    if (!message?.trim()) return ONLY_TEXT;
    try { return talk(user, message); } catch (e) { console.error('Ошибка диалога:', e); return FAILED; }
  };

  // Meta и Twilio могут прислать одно сообщение дважды: второй раз бот его не обрабатывает
  const seen = new Map();
  const remember = (id, value) => { seen.set(id, value); if (seen.size > 2000) seen.delete(seen.keys().next().value); };

  async function deliver({ phoneId, to }, body) {
    for (const part of split(body, 4000)) {
      const payload = JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...to, type: 'text', text: { body: part } });
      for (let attempt = 1; ; attempt++) {
        let problem;
        try {
          const r = await send(`${graph}/${encodeURIComponent(phoneId)}/messages`, {
            method: 'POST', headers: { Authorization: `Bearer ${WA_TOKEN}`, 'Content-Type': 'application/json' }, body: payload, signal: AbortSignal.timeout(10000),
          });
          if (r.ok) break;
          const { error } = await r.json().catch(() => ({}));
          problem = `код ${error?.code ?? r.status}: ${error?.message ?? 'без описания'}`;
          if (r.status < 500) attempt = 2; // ошибка в настройках, повтор не поможет
        } catch (e) { problem = e.message; }
        if (attempt >= 2) { console.error(`WhatsApp не принял ответ, ${problem}`); return; }
      }
    }
  }
  const queue = new Map(); // ответы одному гостю уходят по порядку
  const enqueue = (user, job) => {
    const next = (queue.get(user) ?? Promise.resolve()).then(job).finally(() => { if (queue.get(user) === next) queue.delete(user); });
    queue.set(user, next);
    return next;
  };

  return {
    metaOn, twilioOn, publicUrl,
    idle: () => Promise.all(queue.values()),

    /** Meta проверяет адрес один раз при настройке. */
    metaVerify(query) {
      if (!metaOn) return off;
      return query.get('hub.mode') === 'subscribe' && sameSecret(query.get('hub.verify_token'), WA_VERIFY_TOKEN) ? text(200, query.get('hub.challenge') ?? '') : text(403, 'Неверный проверочный код');
    },

    /** Сразу отвечаем 200, а сообщение гостю отправляем отдельным запросом. */
    meta(raw, signature) {
      if (!metaOn) return off;
      if (!sameSecret(signature, `sha256=${createHmac('sha256', WA_APP_SECRET).update(raw).digest('hex')}`)) return text(403, 'Неверная подпись');
      let body;
      try { body = JSON.parse(raw); } catch { return text(400, 'Некорректный запрос'); }
      for (const m of metaMessages(body)) {
        if (!m.id || !m.user || !m.phoneId || seen.has(m.id)) continue;
        remember(m.id, true);
        const user = hide(WA_APP_SECRET, m.user), reply = answer(user, m.text);
        enqueue(user, () => deliver(m, reply));
      }
      return text(200);
    },

    /** Twilio ждёт ответ гостю прямо в теле ответа (TwiML). */
    twilio(raw, signature, path) {
      if (!twilioOn) return off;
      const params = Object.fromEntries(new URLSearchParams(raw.toString('utf8')));
      if (!sameSecret(signature, twilioSignature(TWILIO_AUTH_TOKEN, publicUrl + path, params))) return text(403, 'Неверная подпись');
      if (!params.From || !params.MessageSid) return text(400, 'Некорректный запрос');
      if (!seen.has(params.MessageSid)) remember(params.MessageSid, answer(hide(TWILIO_AUTH_TOKEN, params.From), params.Body));
      const xml = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
      const messages = split(seen.get(params.MessageSid), 1500).map((p) => `<Message>${xml(p)}</Message>`).join('');
      return { code: 200, type: 'text/xml', body: `<?xml version="1.0" encoding="UTF-8"?><Response>${messages}</Response>` };
    },
  };
}
