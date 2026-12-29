import base from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHmac, randomFillSync } from 'node:crypto';
import { createWhatsApp, twilioSignature } from '../src/whatsapp.js';
import { hear } from '../src/voice.js';
import { handle, newSession } from '../src/bot.js';
import { at, chat } from './helper.js';

// Реальные Ogg/Opus в памяти, без записи гостя и обращений к провайдерам.
const env = {
  FFMPEG_PATH: process.env.FFMPEG_PATH, GROQ_API_KEY: 'test', WA_TOKEN: 'wa', WA_APP_SECRET: 'sig', WA_VERIFY_TOKEN: 'verify',
  PUBLIC_URL: 'https://example.test', TWILIO_ACCOUNT_SID: 'AC123', TWILIO_AUTH_TOKEN: 'tw',
};
// Без FFmpeg собрать звук нечем: пропускаем с понятной причиной, а не роняем весь npm test
const ffmpeg = spawnSync(env.FFMPEG_PATH || 'ffmpeg', ['-version'], { windowsHide: true }).status === 0;
const test = (name, run) => base(name, { skip: !ffmpeg && 'нужен FFmpeg: установите его или укажите FFMPEG_PATH в .env' }, run);
function ogg(seconds, silence = false) {
  const input = Buffer.alloc(16000 * 2 * seconds);
  if (!silence) randomFillSync(input);
  return execFileSync(env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-f', 's16le', '-ar', '16000', '-ac', '1',
    '-i', 'pipe:0', '-c:a', 'libopus', '-b:a', '12k', '-f', 'ogg', 'pipe:1'], { input, windowsHide: true });
}
const audio = ffmpeg && ogg(0.7);
const media = { provider: 'meta', graph: 'https://graph.facebook.com/v27.0', auth: 'Bearer wa', phoneId: '15', id: '71' };
const url = 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=71';
function meta(wa, messages, bad = false) {
  const value = { metadata: { phone_number_id: '15' }, messages };
  const raw = Buffer.from(JSON.stringify({ entry: [{ changes: [{ field: 'messages', value }] }] }));
  return wa.meta(raw, bad ? '' : 'sha256=' + createHmac('sha256', 'sig').update(raw).digest('hex'));
}
const note = { id: 'audio-1', type: 'audio', audio: { id: '71', voice: true }, from: '70000000000' };
function api(transcript, fixed = transcript, status = 'ok') {
  const calls = [], replies = [];
  async function send(path, opts) {
    calls.push([path, opts]);
    if (path === media.graph + '/71?phone_number_id=15') return Response.json({ url });
    if (path === url) return new Response(audio);
    if (path === 'https://api.groq.com/openai/v1/audio/transcriptions') {
      return Response.json({ text: transcript, segments: [{ text: transcript, avg_logprob: -0.2, no_speech_prob: 0.01 }] });
    }
    if (path === 'https://api.groq.com/openai/v1/chat/completions') {
      const content = JSON.stringify({ status, text: fixed });
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
    }
    if (path === media.graph + '/15/messages') {
      replies.push(JSON.parse(opts.body).text.body);
      return Response.json({});
    }
    throw Error('unexpected endpoint');
  }
  return { calls, replies, send };
}

test('Meta: подпись, защита от повторов, RU+KK, коррекция и порядок корзины', async () => {
  const stt = api('Маған екі донэр микс керек, ащы емес', 'Маған екі донер микс керек, ащы емес');
  const s = newSession(), heard = [];
  const wa = createWhatsApp((user, text) => {
    heard.push([user, text]); return handle(s, text, at('15:00'), () => 1);
  }, env, stt.send);
  assert.equal(meta(wa, [note], true).code, 403); assert.equal(stt.calls.length, 0);
  assert.equal(meta(wa, [note]).code, 200); assert.equal(heard.length, 0);
  meta(wa, [note, { id: 'm2', from: note.from, text: { body: 'иә' } }]);
  await wa.idle();
  assert.deepEqual(heard.map(x => x[1]), ['Маған екі донер микс керек, ащы емес', 'иә']);
  assert.equal(heard[0][0], heard[1][0]);
  assert.match(stt.replies[0], /7 380/); assert.equal(s.pending, 'mode');
  assert.equal(stt.calls.length, 6);
  const [info, download, transcribe, llm] = stt.calls.map(x => x[1]);
  for (const opt of [info, download, transcribe, llm]) assert.ok(opt.signal instanceof AbortSignal);
  assert.equal(info.headers.Authorization, 'Bearer wa'); assert.equal(download.headers.Authorization, 'Bearer wa');
  assert.equal(transcribe.headers.Authorization, 'Bearer test');
  assert.equal(transcribe.body.get('model'), 'whisper-large-v3');
  assert.equal(transcribe.body.get('response_format'), 'verbose_json');
  assert.equal(transcribe.body.get('temperature'), '0');
  assert.equal(transcribe.body.has('language'), false);
  assert.match(transcribe.body.get('prompt'), /Русский и қазақша.*заказды/);
  assert.deepEqual(Buffer.from(await transcribe.body.get('file').arrayBuffer()), audio);
  assert.equal(JSON.parse(llm.body).model, 'openai/gpt-oss-20b');
  assert.equal(llm.headers.Authorization, 'Bearer test');
  assert.ok(!llm.body.includes(note.from));
});

test('Без Groq не скачиваем голос даже при наличии старого ключа', async () => {
  const stt = api('да');
  const wa = createWhatsApp((_, t) => t, { ...env, GROQ_API_KEY: '', OPENAI_API_KEY: 'old' }, stt.send);
  meta(wa, [note]); await wa.idle();
  assert.deepEqual(stt.calls.map(([u]) => u), [media.graph + '/15/messages']);
  assert.match(stt.replies[0], /только текст/);
});

test('Лимит Groq на любом этапе — без повторов, платной замены и изменения заказа', async () => {
  for (const step of ['audio/transcriptions', 'chat/completions']) {
    const stt = api('да'), paths = [];
    const wa = createWhatsApp((_, t) => t, { ...env, OPENAI_API_KEY: 'old' }, (u, o) => {
      paths.push(u);
      return u.endsWith(step) ? new Response(null, { status: 429 }) : stt.send(u, o);
    });
    meta(wa, [note, { id: 'later', from: note.from, text: { body: 'донер' } }]); await wa.idle();
    const groq = 'https://api.groq.com/openai/v1/';
    assert.deepEqual(paths.slice(2, -2), [groq + 'audio/transcriptions', ...(step === 'chat/completions' ? [groq + step] : [])]);
    assert.match(stt.replies[0], /Лимит.*текстом/);
    assert.equal(stt.replies[1], 'донер');
  }
});

test('Смешанная отмена после заказа попадает к оператору. Вопрос без товара требует уточнения', async () => {
  const s = newSession(), questions = [];
  const talk = (_, q) => handle(s, q, at('15:00'), () => 51, (kind, x) => { if (kind === 'question') questions.push(x); });
  for (const q of ['Донер микс', 'да', 'самовывоз', 'нет', '18:55', 'карта', 'да']) talk('', q);
  const q = 'Брат, анау заказды отменить етіп тасташ, доставка не успевает уже';
  const stt = api(q), wa = createWhatsApp(talk, env, stt.send);
  meta(wa, [note]); await wa.idle();
  assert.ok(questions.some(t => t.includes('51') && t.includes('отменить')));
  assert.match(stt.replies[0], /оператор/);
  const ask = api('Салем, қанша стоит вот этот товар?', '', 'need_item');
  const result = await hear(media, env, ask.send);
  assert.match(result.reply, /Какое блюдо/); assert.doesNotMatch(result.reply, /₸/);
});

test('Twilio: Basic только на API, CDN без ключа, пустой TwiML, два ответа по REST', async () => {
  const path = '/whatsapp/twilio', base = 'https://api.twilio.com/2010-04-01/Accounts/AC123';
  const params = { AccountSid: 'AC123', MessageSid: 'SM45', From: 'whatsapp:+70000000000', To: 'whatsapp:+70000000001',
    NumMedia: '1', MediaContentType0: 'audio/ogg; codecs=opus', MediaUrl0: base + '/Messages/SM45/Media/ME99' };
  const cdn = 'https://mms.twiliocdn.com/sample', stt = api('Сәлем, два донера');
  const calls = [], replies = [];
  const wa = createWhatsApp((_, t) => t, env, async (u, opt) => {
    calls.push([u, opt.headers.Authorization]);
    if (u === params.MediaUrl0) return Response.redirect(cdn, 302);
    if (u === cdn) return new Response(audio);
    if (u === base + '/Messages.json') { replies.push(Object.fromEntries(opt.body)); return Response.json({}); }
    return stt.send(u, opt);
  });
  const post = (p, sig = twilioSignature('tw', env.PUBLIC_URL + path, p)) => wa.twilio(Buffer.from(new URLSearchParams(p).toString()), sig, path);
  assert.equal(post(params, 'bad').code, 403); assert.equal(calls.length, 0);
  assert.match(post(params).body, /<Response><\/Response>/); post(params);
  post({ AccountSid: 'AC123', MessageSid: 'SM46', From: params.From, To: params.To, Body: 'да' });
  await wa.idle();
  const auth = 'Basic ' + Buffer.from('AC123:tw').toString('base64');
  assert.deepEqual(calls.slice(0, 2), [[params.MediaUrl0, auth], [cdn, undefined]]);
  assert.equal(calls.at(-1)[1], auth);
  assert.deepEqual(replies, ['Сәлем, два донера', 'да'].map(Body => ({ From: params.To, To: params.From, Body })));
});

test('Twilio: отклоняем перенаправление на посторонний сайт до отправки запроса', async () => {
  const accountUrl = 'https://api.twilio.com/2010-04-01/Accounts/AC123';
  const url = accountUrl + '/Messages/SM9/Media/ME8', calls = [];
  const result = await hear({ provider: 'twilio', accountUrl, id: 'SM9', url, auth: 'Basic test' }, env, async u => {
    calls.push(u);
    return Response.redirect('https://mms.twiliocdn.com.example.org/recording');
  });
  assert.deepEqual(calls, [url]); assert.match(result.reply, /недоступен/);
});

test('На четвёртое одновременное голосовое просим текст без скачивания файла', async () => {
  const stt = api('донер');
  const wa = createWhatsApp((_, t) => t, env, stt.send);
  meta(wa, [1, 2, 3, 4].map(n => ({ ...note, id: 'm' + n, from: 'test' + n })));
  await wa.idle();
  assert.equal(stt.calls.filter(([u]) => u === url).length, 3);
  assert.equal(stt.replies.filter(t => t === 'донер').length, 3);
  assert.ok(stt.replies.some(t => /много голосовых/.test(t)));
});

test('Ограничения до STT: тишина, подмена, граница 120 с, превышение по времени и размеру', async () => {
  for (const [data, message] of [[ogg(1, true), /Не расслышал/], [Buffer.from('mp3'), /Не расслышал/],
    [Buffer.from('OggS123OpusHead'), /Не расслышал/], [ogg(120.2), /2 минут/], [Buffer.alloc(4 * 1024 * 1024 + 1), /4 МБ/]]) {
    let calls = 0;
    const result = await hear(media, env, async () => ++calls === 1 ? Response.json({ url }) : new Response(data));
    assert.match(result.reply, message); assert.equal(calls, 2);
  }
  const longest = ogg(120), stt = api('донер');
  assert.equal((await hear(media, env, (u, o) => u === url ? new Response(longest) : stt.send(u, o))).text, 'донер');
});

test('Плохая запись, ошибки сети, пустой ответ и посторонние URL не меняют заказ', async () => {
  for (const [where, response] of [
    ['phone_number_id', () => Response.json({ url: 'https://example.org/test' })],
    ['attachments', () => new Response(null, { status: 403 })],
    ['transcriptions', () => Response.json({ text: '' })],
    ['transcriptions', () => Response.json({ text: 'да', segments: [{ text: 'да', avg_logprob: -3 }] })],
    ['transcriptions', () => Response.json({ text: 'да', segments: [{ text: 'да', no_speech_prob: 0.94 }] })],
    ['completions', () => { throw new DOMException('timeout', 'TimeoutError'); }],
  ]) {
    let talks = 0;
    const stt = api('донер');
    const wa = createWhatsApp(() => { talks++; return 'ok'; }, env, (u, o) => u.includes(where) ? response() : stt.send(u, o));
    meta(wa, [note]); await wa.idle();
    assert.equal(talks, 0); assert.match(stt.replies[0], /Не расслышал|недоступен/);
    assert.ok(!stt.calls.some(([u]) => u.includes('example.org')));
  }
  assert.match((await hear(media, env, api('шум', '', 'unclear').send)).reply, /Не расслышал/);
});

test('Корректор не меняет числа, отрицание или намерение подтвердить', async () => {
  for (const [q, fixed] of [['2 донера', '3 донера'], ['не надо', 'надо'], ['жоқ', 'иә'], ['да?', 'да'],
    ['да?', 'отменить'], ['без лука', 'без сыра'], ['бес донер', 'екі донер'], ['на 19:30', 'на 19:00'], ['на 19:30', 'на 19 30']]) {
    assert.equal((await hear(media, env, api(q, fixed).send)).text, q);
  }
});

test('вопрос после коррекции не подтверждает заказ даже в длинной фразе', async () => {
  for (const [raw, fixed] of [
    ['Да всё верно подтверждаю', 'Да, всё верно, подтверждаю?'],
    ['Иә бәрі дұрыс растаймын', 'Иә, бәрі дұрыс, растаймын？'],
    ['Да, спасибо, всё верно', 'Да? Спасибо, всё верно.'],
  ]) {
    const c = chat();
    for (const t of ['Два донера микс', 'Доставка по городу к 18:25, Kaspi', 'нет', 'Тестовая 25']) c.send(t);
    assert.equal(c.s.pending, 'confirm');
    const result = await hear(media, env, api(raw, fixed).send);
    if (/[?？]$/.test(fixed)) {
      assert.equal(result.text, fixed);
      c.send(result.text);
    } else assert.match(result.reply, /Не расслышал/);
    assert.equal(c.orders.length, 0, raw);
    assert.equal(c.s.pending, 'confirm');
  }
});

test('корректор не угадывает название улицы перед словом «дом» или «көшесі»', async () => {
  for (const [raw, fixed] of [
    ['Мира, дом 25', 'Мила, дом 25'], ['Тестовая улица 25', 'Текстовая улица 25'],
    ['Есіл көшесі 25', 'Еріл көшесі 25'], ['Тестовая, дом двадцать пять', 'Текстовая, дом двадцать пять'],
  ]) assert.equal((await hear(media, env, api(raw, fixed).send)).text, raw);
});
