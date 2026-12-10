-- +goose Up
-- +goose StatementBegin
-- Таблица токенов восстановления пароля. Аналогична email_verifications:
-- в БД хранится только SHA-256 хеш токена, сам токен уходит в письмо.
-- Один пользователь может иметь несколько выпущенных токенов:
-- used_at != NULL означает, что токен больше недействителен
-- (использован или заменён при повторном запросе восстановления).
CREATE TABLE password_resets (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    token_hash VARCHAR(64) UNIQUE NOT NULL,   -- SHA-256 в hex (64 символа)
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
    CONSTRAINT fk_password_reset_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX idx_password_reset_user ON password_resets(user_id);
CREATE INDEX idx_password_reset_hash ON password_resets(token_hash);
-- Индекс для cooldown/лимитов (последняя отправка по пользователю).
CREATE INDEX idx_password_reset_user_created ON password_resets(user_id, created_at DESC);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS password_resets;
-- +goose StatementEnd
