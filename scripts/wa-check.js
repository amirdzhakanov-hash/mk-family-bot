// Проверка тестового номера Meta: npm run wa:check
// Показывает номер и подписывает приложение на сообщения аккаунта. Без подписки бот молчит.
const { WA_TOKEN: token, WA_ACCOUNT_ID: account } = process.env;
const graph = process.env.WA_GRAPH_URL || 'https://graph.facebook.com/v27.0';
if (!token || !account) {
  console.error('Заполните в .env WA_TOKEN и WA_ACCOUNT_ID (WhatsApp Business Account ID со страницы API Setup).');
  process.exit(1);
}

async function api(method, path) {
  const r = await fetch(`${graph}/${account}/${path}`, { method, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: код ${d.error?.code ?? r.status}, ${d.error?.message ?? 'без описания'}`);
  return d;
}

try {
  const { data: numbers = [] } = await api('GET', 'phone_numbers');
  console.log(numbers.length ? `Ключ работает. Номер бота: ${numbers.map((n) => n.display_phone_number).join(', ')}` : 'Ключ работает, но номеров в аккаунте нет. Проверьте WA_ACCOUNT_ID.');
  const { data: apps = [] } = await api('GET', 'subscribed_apps');
  if (apps.length) console.log('Приложение уже подписано на сообщения.');
  else { await api('POST', 'subscribed_apps'); console.log('Приложение подписано на сообщения.'); }
} catch (e) {
  console.error(`Не получилось. ${e.message}\nЧастая причина: ключ WA_TOKEN устарел или у него нет прав whatsapp_business_messaging и whatsapp_business_management.`);
  process.exitCode = 1;
}
