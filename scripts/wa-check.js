// Подключение и проверка WhatsApp: npm run wa:check. Ключи берёт из .env и на экран не выводит.
// Проверяет ключи у Meta и на Render, подписывает приложение на сообщения и сообщает Meta адрес бота.
import { createHmac } from 'node:crypto';

const { WA_TOKEN: token, WA_APP_SECRET: secret, WA_VERIFY_TOKEN: verify, WA_ACCOUNT_ID: account } = process.env;
const graph = process.env.WA_GRAPH_URL || 'https://graph.facebook.com/v27.0';
const site = (process.env.PUBLIC_URL || 'https://mk-family-bot.onrender.com').replace(/\/+$/, ''), webhook = `${site}/whatsapp/meta`;
const empty = ['WA_TOKEN', 'WA_APP_SECRET', 'WA_VERIFY_TOKEN', 'WA_ACCOUNT_ID'].filter((k) => !process.env[k]);
const done = (text) => console.log(`✔ ${text}`);
const stop = (text) => { throw new Error(text); };
const ask = (url, options, ms = 20000) => fetch(url, { ...options, signal: AbortSignal.timeout(ms) }).catch(() => stop(`Нет связи с ${new URL(url).host}, повторите позже.`));

/** why объясняет по-русски, что исправить, если Meta ответила ошибкой. */
async function meta(method, path, why, params = {}) {
  const data = new URLSearchParams(params), get = method === 'GET';
  const r = await ask(`${graph}/${path}${get ? `?${data}` : ''}`, { method, ...(!get && { body: data }), headers: params.access_token ? {} : { Authorization: `Bearer ${token}` } });
  const d = await r.json().catch(() => ({}));
  return r.ok ? d : stop(`${why}\n  Ответ Meta: код ${d.error?.code ?? r.status}, ${d.error?.message ?? 'без описания'}`);
}

async function checkMeta() {
  const app = await meta('GET', 'app', 'WA_TOKEN не работает: скопируйте ключ целиком или создайте новый.');
  const access_token = `${app.id}|${secret}`;
  const { data: key } = await meta('GET', 'debug_token', `WA_APP_SECRET не от приложения «${app.name}».`, { input_token: token, access_token });
  const lacks = ['whatsapp_business_messaging', 'whatsapp_business_management'].filter((x) => !key.scopes?.includes(x));
  if (lacks.length) stop(`У WA_TOKEN нет прав ${lacks.join(', ')}: создайте ключ заново и отметьте их.`);
  const hours = key.expires_at ? (key.expires_at * 1000 - Date.now()) / 36e5 : Infinity;
  done(`Ключи подходят к приложению «${app.name}»${hours < 48 ? `, но WA_TOKEN временный: перестанет работать через ${Math.max(1, Math.round(hours))} ч` : ''}`);
  const { data: numbers = [] } = await meta('GET', `${account}/phone_numbers`, 'WA_ACCOUNT_ID не подходит: нужен WhatsApp Business Account ID, а не Phone number ID.');
  if (!numbers.length) stop('В аккаунте WA_ACCOUNT_ID нет номеров.');
  // Подписываем всегда: в списке подписок может быть только служебное приложение Meta
  await meta('POST', `${account}/subscribed_apps`, 'Не получилось подписать приложение на сообщения.');
  done('Приложение подписано на сообщения аккаунта');
  return { app, access_token, number: numbers[0].display_phone_number };
}

async function checkBot() {
  for (let i = 1; ; i++) { // на бесплатном тарифе бот засыпает, Render будит его около минуты
    const awake = await ask(`${site}/health`, {}, 90000).then((r) => r.json()).catch(() => null);
    if (awake?.ok) break;
    if (i === 6) stop(`Бот не отвечает: ${site}`);
    await new Promise((z) => setTimeout(z, 10000));
  }
  const seen = await ask(`${webhook}?${new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': verify, 'hub.challenge': 'ok' })}`);
  if (seen.status === 503) stop('На Render нет ключей: добавьте в Environment WA_TOKEN, WA_APP_SECRET и WA_VERIFY_TOKEN и дождитесь перезапуска.');
  if (seen.status !== 200) stop('WA_VERIFY_TOKEN на Render отличается от .env.');
  const signature = `sha256=${createHmac('sha256', secret).update('{}').digest('hex')}`, signed = await ask(webhook, { method: 'POST', body: '{}', headers: { 'X-Hub-Signature-256': signature } });
  if (signed.status !== 200) stop('WA_APP_SECRET на Render отличается от .env.');
  done('На Render те же ключи, бот готов принимать сообщения');
  const log = await (await ask(`${webhook}?${new URLSearchParams({ 'hub.mode': 'log', 'hub.verify_token': verify })}`)).text();
  console.log(log ? `  Что было с сообщениями после запуска бота:\n  ${log.replaceAll('\n', '\n  ')}` : '  После запуска бота сообщений ещё не было');
}

try {
  if (empty.length) stop(`Заполните в .env: ${empty.join(', ')}. Где их взять, написано в README.`);
  const { app, access_token, number } = await checkMeta();
  await checkBot();
  await meta('POST', `${app.id}/subscriptions`, `Meta не приняла адрес бота через API. Укажите его сами: Use cases > Customize > Configuration.
  Callback URL: ${webhook}
  Verify token: значение WA_VERIFY_TOKEN из .env. Затем включите поле messages. Если это уже сделано, всё в порядке.`,
  { object: 'whatsapp_business_account', callback_url: webhook, verify_token: verify, fields: 'messages', access_token });
  done('Meta знает адрес бота, поле messages включено');
  console.log(`\nНомер бота: ${number}. Напишите ему «привет»: https://wa.me/${number.replace(/\D/g, '')}\nЕсли бот молчит, опубликуйте приложение в Meta (Publish) и проверьте, что ваш номер добавлен в поле To.`);
} catch (e) {
  console.error(`✖ ${e.message}`);
  process.exitCode = 1;
}
