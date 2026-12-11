-- +goose Up
-- +goose StatementBegin
ALTER TABLE users
    ADD COLUMN last_seen TIMESTAMP WITH TIME ZONE;
CREATE INDEX idx_users_last_seen ON users (last_seen) WHERE last_seen IS NOT NULL;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP INDEX IF EXISTS idx_users_last_seen;
ALTER TABLE users
    DROP COLUMN IF EXISTS last_seen;
-- +goose StatementEnd
