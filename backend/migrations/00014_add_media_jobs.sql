-- +goose Up
-- +goose StatementBegin
-- Статус обработки медиа публикации:
--   'none'       — медиа не прикреплялось;
--   'processing' — файл(ы) загружены на сервер и ждут сжатия/публикации в S3;
--   'ready'      — все медиа обработаны и доступны по URL;
--   'failed'     — обработка не удалась (после исчерпания попыток).
--
-- DEFAULT 'ready' — для обратной совместимости: существующие посты уже готовы.
ALTER TABLE posts
    ADD COLUMN media_status VARCHAR(20) NOT NULL DEFAULT 'ready'
        CONSTRAINT chk_posts_media_status
            CHECK (media_status IN ('none', 'processing', 'ready', 'failed'));

-- Персистентная очередь фоновых задач обработки медиа. Хранится в БД, чтобы
-- задачи не терялись при переполнении in-memory очереди или рестарте сервера.
CREATE TABLE media_jobs (
    id SERIAL PRIMARY KEY,
    post_id INT NOT NULL UNIQUE,
    author_id INT NOT NULL,

    -- Пути к временным файлам на диске (пустая строка — файла нет).
    image_path TEXT NOT NULL DEFAULT '',
    image_ext VARCHAR(16) NOT NULL DEFAULT '',
    video_path TEXT NOT NULL DEFAULT '',
    video_ext VARCHAR(16) NOT NULL DEFAULT '',

    status VARCHAR(20) NOT NULL DEFAULT 'queued'
        CONSTRAINT chk_media_jobs_status
            CHECK (status IN ('queued', 'processing', 'done', 'failed')),
    attempts INT NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    -- Удаление поста уносит и его задачу обработки медиа.
    CONSTRAINT fk_media_jobs_post FOREIGN KEY (post_id)
        REFERENCES posts(id) ON DELETE CASCADE
);

-- Индекс для подбора «зависших»/незавершённых задач воркером.
CREATE INDEX idx_media_jobs_status_updated ON media_jobs(status, updated_at);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP INDEX IF EXISTS idx_media_jobs_status_updated;
DROP TABLE IF EXISTS media_jobs;
ALTER TABLE posts DROP CONSTRAINT IF EXISTS chk_posts_media_status;
ALTER TABLE posts DROP COLUMN IF EXISTS media_status;
-- +goose StatementEnd
