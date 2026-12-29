// HTTP-сервер: веб-чат, WhatsApp и панель ресторана.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { handle, newSession } from './bot.js';
import { advice } from './ai.js';
import { panel, saveAsk, saveOrder } from './orders.js';
import { toLocal } from './time.js';
import { createWhatsApp, sameSecret } from './whatsapp.js';

const page = (name) => readFileSync(new URL(`../public/${name}`, import.meta.url));
const chatPage = page('index.html'), operatorPage = page('operator.html');
const KEY = process.env.OPERATOR_KEY || '';
const MAX_SESSIONS = 5000, FORGET_AFTER = 180; // минут
const sessions = new Map();

/** Общий вход для всех каналов. Через три часа тишины разговор начинается заново. */
function talk(user, text) {
  const now = toLocal(new Date()), old = sessions.get(user);
  const s = old && now - old.at < FORGET_AFTER ? old.s : { ...newSession(), greeted: user.startsWith('web:') }; // страница веб-чата уже поздоровалась
  sessions.delete(user); sessions.set(user, { s, at: now }); // самый свежий — в конец
  if (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
  if (process.env.AI_TEXT === 'on') {
    try {
      const reply = advice(s, text, now);
      if (reply) return reply;
    } catch {
      console.error('Пропускаю локальную подсказку, продолжаю обычный диалог');
    }
  }
  return handle(s, text, now, (order) => saveOrder(order, user), (kind, what) => saveAsk(kind, what, user));
}
const wa = createWhatsApp(talk);

async function readBody(req, max) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > max) throw new Error('слишком длинный запрос'); chunks.push(c); }
  return Buffer.concat(chunks);
}

const server = createServer(async (req, res) => {
  const send = (code, type, body) => res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }).end(body);
  const json = (code, data) => send(code, 'application/json', JSON.stringify(data));
  const pass = (r) => send(r.code, r.type, r.body);
  try {
    const { pathname, searchParams } = new URL(req.url, 'http://localhost');
    const route = `${req.method} ${pathname}`;
    if (route === 'GET /') return send(200, 'text/html', chatPage);
    if (route === 'GET /operator') return send(200, 'text/html', operatorPage);
    if (route === 'GET /health') return json(200, { ok: true });
    if (route === 'GET /api/panel') {
      const key = req.headers['x-operator-key'], full = sameSecret(key, KEY);
      return key && !full ? json(403, { error: 'Неверный ключ оператора' }) : json(200, panel(full));
    }
    if (route === 'GET /whatsapp/meta') return pass(wa.metaVerify(searchParams));
    if (route === 'POST /whatsapp/meta') return pass(wa.meta(await readBody(req, 3e6), req.headers['x-hub-signature-256']));
    if (pathname.startsWith('/whatsapp/360dialog/')) return pass(wa.sandbox(pathname, req.method === 'POST' ? await readBody(req, 1e5) : null));
    if (route === 'POST /whatsapp/twilio') return pass(wa.twilio(await readBody(req, 1e5), req.headers['x-twilio-signature'], req.url));
    if (route === 'POST /api/chat') {
      let data;
      try { data = JSON.parse(await readBody(req, 8000)); } catch { return json(400, { error: 'Некорректный запрос' }); }
      if (!/^[\w-]{8,64}$/.test(data?.id ?? '') || typeof data.text !== 'string') return json(400, { error: 'Некорректный запрос' });
      return json(200, { reply: talk(`web:${data.id}`, data.text) });
    }
    return json(404, { error: 'Не найдено' });
  } catch (e) {
    console.error('Ошибка запроса:', e);
    if (!res.headersSent) json(500, { error: 'Не получилось ответить, попробуйте ещё раз' });
  }
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  const url = wa.publicUrl || `http://localhost:${port}`, state = (on, path) => (on ? `${url}${path}` : 'выключен');
  console.log(`Веб-чат: ${url}\nПанель: ${url}/operator${KEY ? '' : ' (адреса и вопросы гостей откроет ключ OPERATOR_KEY)'}\nWhatsApp Meta: ${state(wa.metaOn, '/whatsapp/meta')}\nWhatsApp 360dialog: ${wa.sandboxOn ? 'включён' : 'выключен'}\nWhatsApp Twilio: ${state(wa.twilioOn, '/whatsapp/twilio')}`);
});
