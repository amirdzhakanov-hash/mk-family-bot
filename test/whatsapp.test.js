import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createWhatsApp, split, twilioSignature } from '../src/whatsapp.js';

const META = { WA_TOKEN: 'token', WA_APP_SECRET: 'secret', WA_VERIFY_TOKEN: 'verify' };
const sign = (raw) => `sha256=${createHmac('sha256', 'secret').update(raw).digest('hex')}`;
const incoming = (...messages) => Buffer.from(JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '555' }, messages } }] }] }));
const msg = (id, body, extra = {}) => ({ from: '77000000000', id, timestamp: '1', type: 'text', text: { body }, ...extra });
function setup(respond = () => ({ ok: true })) {
  const sent = [], heard = [];
  const wa = createWhatsApp((user, text) => { heard.push([user, text]); return `ответ: ${text}`; }, META, async (url, o) => { sent.push({ url, headers: o.headers, body: JSON.parse(o.body) }); return respond(sent.length); });
  return { wa, sent, heard };
}

test('Meta: проверка адреса', () => {
  const { wa } = setup(), q = (t) => new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': t, 'hub.challenge': '1158201444' });
  assert.deepEqual([wa.metaVerify(q('verify')).code, wa.metaVerify(q('verify')).body], [200, '1158201444']);
  assert.equal(wa.metaVerify(q('чужой')).code, 403);
});

test('Meta: сообщение доходит до бота, ответ уходит гостю, номер не сохраняется', async () => {
  const { wa, sent, heard } = setup(), raw = incoming(msg('a', 'Сәлем, плов бар ма?'));
  assert.equal(wa.meta(raw, sign(raw)).code, 200); await wa.idle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://graph.facebook.com/v27.0/555/messages'); assert.equal(sent[0].headers.Authorization, 'Bearer token');
  assert.deepEqual(sent[0].body, { messaging_product: 'whatsapp', recipient_type: 'individual', to: '77000000000', type: 'text', text: { body: 'ответ: Сәлем, плов бар ма?' } });
  assert.match(heard[0][0], /^wa:[0-9a-f]{16}$/); assert.doesNotMatch(heard[0][0], /7700/);
});

test('Meta: чужая подпись, повтор, отчёты о доставке и голосовые', async () => {
  const { wa, sent, heard } = setup(), raw = incoming(msg('a', 'плов'));
  assert.equal(wa.meta(raw, 'sha256=00').code, 403); assert.equal(wa.meta(raw, undefined).code, 403);
  wa.meta(raw, sign(raw)); wa.meta(raw, sign(raw)); await wa.idle();
  assert.equal(heard.length, 1, 'повтор того же сообщения не обрабатывается');
  const status = Buffer.from(JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: 'x', status: 'read' }] } }] }] }));
  assert.equal(wa.meta(status, sign(status)).code, 200);
  const voice = incoming({ from: '77000000000', id: 'b', type: 'audio', audio: { id: '9' } });
  wa.meta(voice, sign(voice)); await wa.idle();
  assert.equal(heard.length, 1); assert.match(sent.at(-1).body.text.body, /только текст/);
});

test('Meta: гость без номера, порядок ответов, сбои сети', async () => {
  let t = setup(), raw = incoming(msg('a', '1', { from: undefined, from_user_id: 'KZ.123' }), msg('b', '2', { from: undefined, from_user_id: 'KZ.123' }));
  t.wa.meta(raw, sign(raw)); await t.wa.idle();
  assert.deepEqual(t.sent.map((s) => [s.body.recipient, s.body.to, s.body.text.body]), [['KZ.123', undefined, 'ответ: 1'], ['KZ.123', undefined, 'ответ: 2']]);
  const quiet = console.error; console.error = () => {};
  raw = incoming(msg('c', 'плов'));
  t = setup((n) => (n === 1 ? { ok: false, status: 500, json: async () => ({}) } : { ok: true })); t.wa.meta(raw, sign(raw)); await t.wa.idle(); assert.equal(t.sent.length, 2);
  t = setup(() => ({ ok: false, status: 401, json: async () => ({ error: { code: 190, message: 'token expired' } }) })); t.wa.meta(raw, sign(raw)); await t.wa.idle(); assert.equal(t.sent.length, 1);
  console.error = quiet;
});

test('Meta: номер +7 из списка тестового номера пробуем и с восьмёркой, один раз', async () => {
  const errors = [], quiet = console.error; console.error = (x) => errors.push(x);
  const refuse = { ok: false, status: 400, json: async () => ({ error: { code: 131030 } }) }, raw = incoming(msg('a', 'я'.repeat(5000)));
  let t = setup((n) => (n === 1 ? refuse : { ok: true })); t.wa.meta(raw, sign(raw)); await t.wa.idle();
  assert.deepEqual(t.sent.map((s) => s.body.to), ['77000000000', '787000000000', '787000000000'], 'вторая часть сразу уходит на верный номер'); assert.equal(errors.length, 0);
  t = setup(() => refuse); const one = incoming(msg('b', 'плов')); t.wa.meta(one, sign(one)); await t.wa.idle();
  assert.equal(t.sent.length, 2); assert.deepEqual(errors, ['WhatsApp не принял ответ, код 131030']);
  console.error = quiet;
});

test('Meta: журнал показывает, что случилось с ответом, без номера и текста', async () => {
  const errors = [], quiet = console.error; console.error = (x) => errors.push(x);
  const { wa } = setup((n) => (n === 1 ? { ok: true } : { ok: false, status: 400, json: async () => ({ error: { code: 131047 } }) }));
  const log = (token, mode = 'log') => wa.metaVerify(new URLSearchParams({ 'hub.mode': mode, 'hub.verify_token': token }));
  const status = (s) => Buffer.from(JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { statuses: [s] } }] }] }));
  for (const raw of [incoming(msg('a', 'плов')), incoming(msg('b', 'чай', { from: undefined, from_user_id: 'KZ.123' })), status({ status: 'delivered' }), status({ status: 'failed', errors: [{ code: 131030 }] })]) { wa.meta(raw, sign(raw)); await wa.idle(); }
  console.error = quiet;
  assert.deepEqual(log('verify').body.split('\n').map((x) => x.replace(/^\d\d:\d\d:\d\d /, '')), ['прислал сообщение, номер 77…, цифр 11', 'принял ответ', 'прислал сообщение, номер скрыт', 'не принял ответ, код 131047', 'ответ: delivered', 'не доставил ответ, код 131030']);
  assert.deepEqual(errors, ['WhatsApp не принял ответ, код 131047', 'WhatsApp не доставил ответ, код 131030']);
  assert.equal(log('чужой').code, 403); assert.equal(log('verify', 'x').code, 403);
});

test('Twilio: подпись совпадает с эталонным примером Twilio', () => {
  assert.equal(twilioSignature('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', { CallSid: 'CA1234567890ABCDE', Caller: '+14158675309', Digits: '1234', From: '+14158675309', To: '+18005551212' }), 'RSOYDt4T1cUTdK1PDd93/VVr8B8=');
});

test('Twilio: ответ, экранирование, повтор и чужая подпись', () => {
  const heard = [];
  const wa = createWhatsApp((u, t) => { heard.push(u); return `«A&B» <b> ${t}`; }, { TWILIO_AUTH_TOKEN: 'tok', RENDER_EXTERNAL_URL: 'https://bot.onrender.com/' });
  const params = { From: 'whatsapp:+77000000000', Body: 'плов & чай', MessageSid: 'SM1', NumMedia: '0' }, raw = Buffer.from(new URLSearchParams(params).toString());
  const s = twilioSignature('tok', 'https://bot.onrender.com/whatsapp/twilio', params);
  const r = wa.twilio(raw, s, '/whatsapp/twilio');
  assert.equal(r.code, 200); assert.equal(r.body, '<?xml version="1.0" encoding="UTF-8"?><Response><Message>«A&amp;B» &lt;b&gt; плов &amp; чай</Message></Response>');
  assert.equal(wa.twilio(raw, s, '/whatsapp/twilio').body, r.body); assert.equal(heard.length, 1); assert.doesNotMatch(heard[0], /7700/);
  assert.equal(wa.twilio(raw, 'x', '/whatsapp/twilio').code, 403);
});

test('без настроек каналы выключены', () => {
  const wa = createWhatsApp(() => 'x', {});
  assert.deepEqual([wa.metaVerify(new URLSearchParams()).code, wa.meta(Buffer.from('{}'), 'x').code, wa.twilio(Buffer.from(''), 'x', '/').code], [503, 503, 503]);
});

test('длинный ответ делится без потерь', () => {
  const text = Array.from({ length: 60 }, (_, i) => `строка ${i} ${'а'.repeat(60)}`).join('\n'), parts = split(text, 1500);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 1500)); assert.equal(parts.join('\n'), text);
});
