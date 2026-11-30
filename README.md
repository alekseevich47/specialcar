# СпецТехника

Мини-приложение заявок на спецтехнику для Telegram и MAX. Один веб-клиент, сервер на PocketBase, уведомления — отдельный процесс бота. Чата внутри приложения нет: «Написать» открывает личный диалог мессенджера.

## Локально

Нужны Node.js 22 и бинарник PocketBase 0.42.3.

```bash
cp .env.example .env
npm install --prefix apps/web
npm test

# терминал API
export ALLOW_DEV_AUTH=1 REENCODE_REQUIRED=0
export TG_BOT_TOKEN=dev-token MAX_BOT_TOKEN=dev-token
export IP_HASH_SALT=local PHONE_HASH_SALT=local
pocketbase serve --http 127.0.0.1:8090 \
  --dir ./pb_data \
  --migrationsDir apps/pocketbase/pb_migrations \
  --hooksDir apps/pocketbase/pb_hooks

# терминал UI
VITE_ALLOW_DEV_AUTH=1 npm run dev --prefix apps/web
```

Первый суперпользователь:

```bash
pocketbase superuser upsert admin@example.com 'long-password' --dir ./pb_data
```

Админка: `http://127.0.0.1:8090/_/`. В браузере без мессенджера кнопки тестового входа появляются только при `VITE_ALLOW_DEV_AUTH=1` и `ALLOW_DEV_AUTH=1`. В бою оба флага выключены, и без `initData` остаётся экран «Откройте в Telegram или MAX».

Перекодирование фото локально:

```bash
npm install --prefix apps/pocketbase/tools
export REENCODE_REQUIRED=1
export REENCODE_SCRIPT=$PWD/apps/pocketbase/tools/reencode.mjs
```

Проверка API при запущенном PocketBase: `node scripts/api-flow.mjs`.

## Docker

Из каталога `infra`, рядом с заполненным `.env`:

```bash
docker compose up --build
```

Контейнерный Caddy отдаёт фронт и `/api` по **HTTP** на `127.0.0.1:8098`. TLS и публичные 80/443 — на хостовом nginx (SNI → `127.0.0.1:8443`, прокси на `:8098`). `/_/` открыт только с частных сетей. Порт PocketBase наружу не публикуется.

## Telegram

1. В BotFather: `/newbot`, затем `/newapp` (или Menu Button → Web App) с URL `https://<домен>`.
2. Токен бота — в `TG_BOT_TOKEN`, username без `@` — в `TG_BOT_USERNAME`.
3. Вебхук:

```bash
curl -X POST "https://api.telegram.org/bot$TG_BOT_TOKEN/setWebhook" \
  -H "Content-Type: application/json" \
  -d "{\"url\":\"https://<домен>/api/webhooks/tg\",\"secret_token\":\"$TG_WEBHOOK_SECRET\"}"
```

`TG_WEBHOOK_SECRET` совпадает с секретом, которым PocketBase проверяет заголовок `X-Telegram-Bot-Api-Secret-Token`.

## MAX

1. Бот и мини-приложение создаются в кабинете MAX для бизнеса. URL мини-приложения — тот же домен.
2. Токен — `MAX_BOT_TOKEN`, ник бота — `MAX_BOT_USERNAME`.
3. Подписка на события (порт 443, сертификат доверенного УЦ или Минцифры):

```bash
curl -X POST "https://platform-api2.max.ru/subscriptions" \
  -H "Authorization: $MAX_BOT_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"url\":\"https://<домен>/api/webhooks/max\",\"secret\":\"$MAX_WEBHOOK_SECRET\",\"update_types\":[\"message_created\",\"bot_started\"]}"
```

Подпись `initData` проверяется на сервере так же, как у Telegram: ключ `HMAC-SHA256("WebAppData", token)`, затем подпись строки параметров. Клиентскому `initDataUnsafe` сервер не доверяет.

Уведомления пользователю шлёт `apps/bot`: PocketBase вызывает `BOT_INTERNAL_URL/notify` с заголовком `X-Internal-Token`. Значение токена — `BOT_INTERNAL_TOKEN`.

## Что где лежит

- `apps/web` — React-мини-приложение.
- `apps/pocketbase/pb_migrations` — схема.
- `apps/pocketbase/pb_hooks` — эндпоинты, квоты, антинакрутка, cron.
- `apps/bot` — исходящие сообщения Telegram и MAX.
- `infra` — Compose, Caddy, скрипт бэкапа.
- `docs/DECISIONS.md` — выбранные трактовки спецификации.
