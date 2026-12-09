# CFU-Board — соцсеть объявлений

Монорепо:

| Каталог | Что внутри |
|---|---|
| `backend/` | Go API (net/http, pgx, MinIO) — см. `backend/docs/README.md` |
| `web/` | Веб-клиент (Next.js 16, shadcn/ui, React Query) |
| `docs/` | Архитектура и проектная документация |
| `docker-compose.yml` | Прод-окружение: app + PostgreSQL + MinIO |

## Быстрый старт (Docker)

```bash
cp .env.example .env        # заполнить JWT_SECRET, пароли и SERVER_IP
docker compose up --build   # из корня репозитория
```

- HTTPS: https://<IP-сервера> (через nginx)
- HTTP редиректит на HTTPS
- Документация (Redoc): https://<IP-сервера>/docs
- Сырая OpenAPI-спека: https://<IP-сервера>/docs/openapi.yaml

> ⚠️ Пока нет домена — используется самоподписанный SSL-сертификат. Браузер покажет предупреждение, это нормально.

## Деплой на сервер (продакшен)

1. Скопируйте окружение и заполните секреты:
   ```bash
   cp .env.example .env
   # отредактируйте .env: SERVER_IP, JWT_SECRET, DB_PASSWORD, и т.д.
   ```

2. Сгенерируйте самоподписанный SSL-сертификат (IP сервера подставить свой):
   ```bash
   ./nginx/ssl/generate-self-signed.sh <IP-сервера>
   ```

3. Поднимите всё:
   ```bash
   docker compose up --build -d
   ```

4. Откройте https://<IP-сервера> в браузере. Примите самоподписанный сертификат.

### Когда появится домен и нужен настоящий SSL (Let's Encrypt)

1. Замените `SERVER_IP` в `.env` на свой домен.
2. Получите сертификат certbot'ом (на хосте, вне Docker):
   ```bash
   certbot certonly --standalone -d <домен>
   ```
3. Скопируйте полученные сертификаты в `nginx/ssl/`:
   ```bash
   sudo cp /etc/letsencrypt/live/<домен>/fullchain.pem nginx/ssl/cfu-board.crt
   sudo cp /etc/letsencrypt/live/<домен>/privkey.pem nginx/ssl/cfu-board.key
   ```
4. Перезапустите nginx:
   ```bash
   docker compose restart nginx
   ```

## Что не пробрасывается наружу

На хосте открыты только порты **80** и **443** (nginx). Бэкенд (8080), фронтенд (3000), PostgreSQL (5432) и MinIO (9000/9001) доступны только внутри Docker-сети.


## Локальная разработка бэкенда

```bash
cd backend
cp .env.example .env        # DATABASE_URL там указывает на localhost
make docker-up              # или поднимите postgres+minio любым способом
make run                    # запуск API
make lint                   # gofmt + vet + тесты
```

Корневой `Makefile` дублирует команды (`make test`, `make docker-up` …) с делегированием в `backend/`,
а также содержит команды для фронтенда (`make web-install`, `make web-dev`, `make web-build`, `make web-typecheck`).

## Переменные окружения

- Корень `.env` — для `docker compose` (образец: `.env.example`).
- `backend/.env` — для локального `go run` без Docker (образец: `backend/.env.example`).
- Оба файла в `.gitignore`, в репозиторий не попадают.

## Архитектура

См. `docs/architecture.md`. Бэкенд организован по слоям (transport/service/repository/domain),
внутренние пакеты находятся в `backend/internal/`, миграции — в `backend/migrations/`.
