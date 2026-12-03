# CFU-Board frontend

Веб-клиент построен на Next.js 16 (App Router), React 19 и TypeScript.

## Стек

- Next.js и React
- TanStack Query для запросов и кэширования данных
- Zod для валидации данных
- Собственный CSS без Tailwind, Radix UI или shadcn/ui
- Шрифт Garet из `public/fonts/ofont.ru_Garet.ttf`
- Публичные ассеты из `public/images`

Логика авторизации, API-клиент и React Query providers сохранены в
`src/lib/auth.tsx`, `src/lib/api.ts`, `src/lib/queries.ts` и
`src/components/providers.tsx`.

## API-прокси

Запросы к `/api/*` проксируются в бэкенд через `next.config.ts`.

- Локально по умолчанию используется `http://localhost:8080`
- Адрес задаётся переменной `API_PROXY_TARGET`

Спецификация бэкенда находится в `../backend/docs/openapi.yaml`.

## Запуск

```bash
npm ci
npm run dev
```

Приложение будет доступно по адресу `http://localhost:3000`.

Проверка типов и прод-сборка:

```bash
npm run typecheck
npm run build
npm start
```

## Docker

Сервис собирается из этого каталога через Dockerfile. Конфигурация прокси
остается в `next.config.ts` и не требует запуска отдельного CORS-сервера.

