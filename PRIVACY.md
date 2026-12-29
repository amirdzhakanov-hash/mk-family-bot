# Политика конфиденциальности / Privacy Policy

Дата: 27 декабря 2026 года. [English version](#privacy-policy)

Это учебный прототип команды хакатона QUATATHON 2027. Бот подбирает блюда ресторанов MK Family и собирает тестовый заказ. Настоящих заказов и платежей нет, поэтому пишите вымышленные адреса и не присылайте личные данные.

## Какие данные получает бот

| Данные | Зачем | Сколько хранятся |
|---|---|---|
| Номер WhatsApp | отправить ответ | не сохраняется: вместо него бот записывает код, по которому номер не восстановить без секретного ключа сервера |
| Сообщения и незаконченный заказ | вести диалог | только в памяти сервера, до перезапуска; после трёх часов тишины разговор начинается заново |
| Отправленный тестовый заказ: блюда, сумма, адрес, время, способ оплаты, пожелания | показать оператору | файл на сервере, не больше 500 последних заказов |
| Вопросы оператору, например об аллергии | чтобы ответил человек | файл на сервере, не больше 100 последних вопросов |
| Названия блюд, которые искали | посчитать популярные запросы | без привязки к гостю |
| Голосовые сообщения, если распознавание включено | превратить речь в текст | бот не сохраняет запись |

Телефон в тексте адреса или вопроса бот заменяет на «[номер скрыт]». Адреса, пожелания и вопросы видны только с ключом оператора. Данные не продаются и не используются для рекламы или рассылок.

## Кто ещё обрабатывает данные

- Meta доставляет сообщения WhatsApp. Если включена песочница 360dialog, сообщения проходят и через неё.
- Render размещает сервер бота (Франкфурт).
- Groq распознаёт голосовые сообщения и исправляет ошибки в их тексте, если распознавание включено. Обычный текст туда не отправляется.

Подсказки по меню и корзине работают на сервере бота. Для них текст не передаётся внешним сервисам ИИ. Классификатор использует готовые примеры и не обучается на переписке гостей.

## Как удалить данные

1. Напишите боту «отмена» или «бас тарту»: незаконченный заказ сотрётся.
2. Отправленные заказы и вопросы стираются при каждом перезапуске сервера. На бесплатном хостинге это происходит, когда боту не пишут 15 минут.
3. Чтобы удалить их раньше, напишите команде в [Issues](https://github.com/amirdzhakanov-hash/mk-family-bot/issues) и укажите номер тестового заказа. Имя, телефон и адрес не указывайте, эта страница открыта для всех.

## Privacy Policy

This is a student prototype built for the QUATATHON 2027 hackathon. The bot suggests dishes from MK Family restaurants and collects a test order. There are no real orders or payments, so please use fictional addresses and do not send personal data.

**What we process and why.** Your WhatsApp number is used only to send a reply and is not stored: the bot keeps a keyed hash instead. Messages and unfinished orders stay in server memory to continue the dialog. Submitted test orders (dishes, total, address, time, payment method, notes) and questions for the operator are kept in a file on the server so that the operator can see them. If voice recognition is enabled, voice messages are converted to text and the bot does not save the recording. We do not sell data or use it for advertising.

**Who else processes it.** Meta delivers WhatsApp messages (through 360dialog when its sandbox is enabled), Render hosts the server (Frankfurt), and Groq transcribes voice messages when recognition is enabled.

Menu and cart suggestions run on the bot server. This feature sends no text to external AI services. Its classifier uses fixed examples and does not train on guest conversations.

**How to delete your data.** Send «отмена» to the bot to erase an unfinished order. Submitted test orders and questions are erased on every server restart, which on free hosting happens after 15 minutes without messages. To delete them sooner, open an [issue](https://github.com/amirdzhakanov-hash/mk-family-bot/issues) with the test order number and no personal details.
