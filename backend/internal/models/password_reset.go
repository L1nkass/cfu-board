package models

import "time"

// PasswordReset — токен восстановления пароля. В БД хранится только его
// SHA-256 хеш (TokenHash); сам токен отдаётся в письме один раз.
// UsedAt != nil означает, что токен более недействителен: либо уже применён,
// либо заменён при повторном запросе восстановления.
type PasswordReset struct {
	ID        int
	UserID    int
	TokenHash string
	ExpiresAt time.Time
	CreatedAt time.Time
	UsedAt    *time.Time
}

// IsExpired — true, если срок действия токена истёк.
func (p *PasswordReset) IsExpired() bool {
	return time.Now().After(p.ExpiresAt)
}

// IsUsed — true, если токен уже был использован или заменён новым.
func (p *PasswordReset) IsUsed() bool {
	return p.UsedAt != nil
}
