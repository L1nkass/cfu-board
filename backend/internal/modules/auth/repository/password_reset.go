package repository

import (
	"context"
	"time"

	"cfu-board/internal/models"

	"github.com/jackc/pgx/v5/pgxpool"
)

// PasswordResetRepository управляет токенами восстановления пароля.
// В БД хранятся только SHA-256 хеши токенов.
type PasswordResetRepository struct {
	pool *pgxpool.Pool
}

// NewPasswordResetRepository создаёт репозиторий токенов восстановления пароля.
func NewPasswordResetRepository(pool *pgxpool.Pool) *PasswordResetRepository {
	return &PasswordResetRepository{pool: pool}
}

// Create сохраняет новый токен восстановления (только его хеш).
func (r *PasswordResetRepository) Create(ctx context.Context, userID int, tokenHash string, expiresAt time.Time) error {
	query := `INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`
	_, err := r.pool.Exec(ctx, query, userID, tokenHash, expiresAt)
	return err
}

// GetByHash находит токен по его SHA-256 хешу. Возвращает pgx.ErrNoRows,
// если токен не найден.
func (r *PasswordResetRepository) GetByHash(ctx context.Context, tokenHash string) (*models.PasswordReset, error) {
	query := `
		SELECT id, user_id, token_hash, expires_at, created_at, used_at
		FROM password_resets
		WHERE token_hash = $1
		LIMIT 1`

	var p models.PasswordReset
	err := r.pool.QueryRow(ctx, query, tokenHash).Scan(
		&p.ID, &p.UserID, &p.TokenHash, &p.ExpiresAt, &p.CreatedAt, &p.UsedAt,
	)
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// MarkUsed помечает конкретный токен как использованный (идемпотентно).
func (r *PasswordResetRepository) MarkUsed(ctx context.Context, id int) error {
	query := `UPDATE password_resets SET used_at = NOW() WHERE id = $1 AND used_at IS NULL`
	_, err := r.pool.Exec(ctx, query, id)
	return err
}

// InvalidateActiveForUser помечает все активные (неиспользованные) токены
// пользователя как использованные. Вызывается при повторном запросе,
// чтобы старые ссылки перестали работать.
func (r *PasswordResetRepository) InvalidateActiveForUser(ctx context.Context, userID int) error {
	query := `UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`
	_, err := r.pool.Exec(ctx, query, userID)
	return err
}

// LastCreatedAt возвращает время создания самого свежего токена пользователя.
// Если токенов нет — возвращает zero time и nil.
func (r *PasswordResetRepository) LastCreatedAt(ctx context.Context, userID int) (time.Time, error) {
	query := `SELECT COALESCE(MAX(created_at), '0001-01-01 00:00:00+00') FROM password_resets WHERE user_id = $1`
	var ts time.Time
	err := r.pool.QueryRow(ctx, query, userID).Scan(&ts)
	return ts, err
}

// CountSince считает токены, созданные пользователем не позднее момента since.
// Используется для ограничения частоты отправок (лимит писем в час).
func (r *PasswordResetRepository) CountSince(ctx context.Context, userID int, since time.Time) (int, error) {
	query := `SELECT COUNT(*) FROM password_resets WHERE user_id = $1 AND created_at >= $2`
	var count int
	err := r.pool.QueryRow(ctx, query, userID, since).Scan(&count)
	return count, err
}
