// npm run wa:check на имитации Meta и настоящем обработчике бота: находит, какой ключ не подходит, и не показывает ключи.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { createWhatsApp, sandboxPath } from '../src/whatsapp.js';

const KEYS = { WA_TOKEN: 'klyuch-111', WA_APP_SECRET: 'sekret-222', WA_VERIFY_TOKEN: 'slovo-333', WA_ACCOUNT_ID: '900' };

/** local — ключи в .env, render — ключи на сервере, meta — особые ответы Meta. */
async function run({ local = {}, render = KEYS, meta = {} } = {}) {
  const wa = createWhatsApp(() => '', render), calls = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), route = `${req.method} ${url.pathname}`; let raw = ''; for await (const c of req) raw += c;
    const json = (code, d) => res.writeHead(code).end(JSON.stringify(d)), form = new URLSearchParams(raw || url.search);
    calls.push([route, Object.fromEntries(form)]);
    if (route === 'GET /health') return json(200, { ok: true });
    if (url.pathname === '/whatsapp/meta') { const r = req.method === 'GET' ? wa.metaVerify(url.searchParams) : wa.meta(Buffer.from(raw), req.headers['x-hub-signature-256']); return res.writeHead(r.code).end(r.body); }
    if (url.pathname.startsWith('/whatsapp/360dialog/')) { const r = wa.sandbox(url.pathname, req.method === 'POST' ? Buffer.from(raw) : null); return res.writeHead(r.code).end(r.body); }
    if (route === 'POST /configs/webhook') return req.headers['d360-api-key'] === 'klyuch-360' ? json(...(meta[route] ?? [200, { url: JSON.parse(raw).url }])) : json(401, {});
    if (meta[route]) return json(...meta[route]);
    if (route === 'GET /app') return req.headers.authorization === 'Bearer klyuch-111' ? json(200, { id: '70', name: 'mk-bot' }) : json(400, { error: { code: 190, message: 'Invalid OAuth access token' } });
    if (form.has('access_token') && form.get('access_token') !== '70|sekret-222') return json(400, { error: { code: 1, message: 'Invalid application secret' } });
    if (route === 'GET /debug_token') return json(200, { data: { app_id: '70', expires_at: 0, scopes: ['whatsapp_business_messaging', 'whatsapp_business_management'] } });
    if (route === 'GET /900/phone_numbers') return json(200, { data: [{ display_phone_number: '+1 555-010-2030' }] });
    if (/^POST \/(900\/subscribed_apps|70\/subscriptions)$/.test(route)) return json(200, { success: true });
    return json(400, { error: { code: 100, message: 'Unsupported request' } });
  });
  await new Promise((z) => server.listen(0, '127.0.0.1', z));
  const url = `http://127.0.0.1:${server.address().port}`;
  const result = await new Promise((z) => execFile(process.execPath, ['scripts/wa-check.js'], { cwd: new URL('..', import.meta.url), env: { ...KEYS, ...local, WA_GRAPH_URL: url, D360_URL: url, PUBLIC_URL: url } }, (e, out, err) => z({ code: e?.code ?? 0, text: out + err })));
  server.close();
  for (const k of ['klyuch-111', 'sekret-222', 'slovo-333', 'klyuch-360', sandboxPath('klyuch-360')]) assert.ok(!result.text.includes(k), `ключ на экране: ${result.text}`);
  return { ...result, calls, url };
}

test('все ключи верны: приложение подписано, Meta получила адрес бота', async () => {
  const { code, text, calls, url } = await run();
  assert.equal(code, 0, text); assert.match(text, /wa\.me\/15550102030/); assert.match(text, /сообщений ещё не было/);
  assert.ok(calls.some(([r]) => r === 'POST /900/subscribed_apps'));
  assert.deepEqual(calls.at(-1), ['POST /70/subscriptions', { object: 'whatsapp_business_account', callback_url: `${url}/whatsapp/meta`, verify_token: 'slovo-333', fields: 'messages', access_token: '70|sekret-222' }]);
});

test('ошибка называет ключ, который нужно исправить', async () => {
  for (const [wrong, answer] of [
    [{ local: { WA_TOKEN: '', WA_ACCOUNT_ID: '' } }, /Заполните в \.env: WA_TOKEN, WA_ACCOUNT_ID/],
    [{ local: { WA_TOKEN: 'staryi' } }, /WA_TOKEN не работает/],
    [{ local: { WA_APP_SECRET: 'chuzhoi' } }, /WA_APP_SECRET не от приложения «mk-bot»/],
    [{ local: { WA_ACCOUNT_ID: '901' } }, /WA_ACCOUNT_ID не подходит/],
    [{ meta: { 'GET /debug_token': [200, { data: { scopes: ['whatsapp_business_management'] } }] } }, /нет прав whatsapp_business_messaging:/],
    [{ render: {} }, /На Render нет ключей/],
    [{ render: { ...KEYS, WA_VERIFY_TOKEN: 'drugoe' } }, /WA_VERIFY_TOKEN на Render отличается/],
    [{ render: { ...KEYS, WA_APP_SECRET: 'drugoi' } }, /WA_APP_SECRET на Render отличается/],
    [{ meta: { 'POST /70/subscriptions': [400, { error: { code: 100, message: 'Unsupported' } }] } }, /Callback URL: .*\/whatsapp\/meta/],
  ]) { const { code, text } = await run(wrong); assert.equal(code, 1, text); assert.match(text, answer); }
});

test('песочница 360dialog: одинаковый ключ в .env и на Render, сообщения не тратятся', async () => {
  const local = { D360_API_KEY: 'klyuch-360' }, { code, text, calls } = await run({ local, render: local });
  assert.equal(code, 0, text); assert.match(text, /360dialog знает адрес бота[^]*wa\.me\/551146733492/);
  assert.deepEqual(calls.map(([r]) => r), ['GET /health', `GET ${sandboxPath('klyuch-360')}`, 'POST /configs/webhook'], 'Meta не трогаем');
  for (const [wrong, answer] of [
    [{ local }, /На Render нет ключа/],
    [{ local, render: { D360_API_KEY: 'staryi' } }, /D360_API_KEY на Render отличается/],
    [{ local: { D360_API_KEY: 'chuzhoi' }, render: { D360_API_KEY: 'chuzhoi' } }, /D360_API_KEY не работает/],
    [{ local, render: local, meta: { 'POST /configs/webhook': [400, {}] } }, /не принял адрес бота, код 400/],
  ]) { const r = await run(wrong); assert.equal(r.code, 1, r.text); assert.match(r.text, answer); }
});

test('временный ключ: предупреждает, через сколько он перестанет работать', async () => {
  const { code, text } = await run({ meta: { 'GET /debug_token': [200, { data: { expires_at: Math.round(Date.now() / 1000) + 7200, scopes: ['whatsapp_business_messaging', 'whatsapp_business_management'] } }] } });
  assert.equal(code, 0, text); assert.match(text, /временный: перестанет работать через 2 ч/);
});
