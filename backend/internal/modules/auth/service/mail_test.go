package service

import (
	"testing"

	"cfu-board/internal/platform/config"
)

// TestMailService_NoSMTP проверяет подушку безопасности: без настроек SMTP
// регистрация не падает — ссылка уходит в лог, возвращается nil.
func TestMailService_NoSMTP(t *testing.T) {
	m := NewMailService(config.SMTPConfig{})
	if err := m.SendVerificationEmail("user@example.com", "tester", "http://x/verify?t=1"); err != nil {
		t.Fatalf("без SMTP ожидался nil, получено %v", err)
	}
}

// TestMailService_NoSMTP_PasswordReset проверяет ту же подушку безопасности
// для письма восстановления пароля: без SMTP возвращается nil, ссылка в логе.
func TestMailService_NoSMTP_PasswordReset(t *testing.T) {
	m := NewMailService(config.SMTPConfig{})
	if err := m.SendPasswordResetEmail("user@example.com", "tester", "http://x/reset-password?t=1"); err != nil {
		t.Fatalf("без SMTP ожидался nil, получено %v", err)
	}
}

// TestMailService_BadFrom проверяет ошибку невалидного отправителя:
// подставляем пароль, но кривой From — go-mail должен отклонить адрес.
func TestMailService_BadFrom(t *testing.T) {
	m := NewMailService(config.SMTPConfig{
		Host:     "localhost",
		Port:     1,
		User:     "not-an-email",
		Password: "secret",
	})
	if err := m.SendVerificationEmail("user@example.com", "tester", "http://x/verify?t=1"); err == nil {
		t.Fatal("ожидалась ошибка невалидного отправителя")
	}
}

// TestMailService_BadFrom_PasswordReset то же самое для письма восстановления.
func TestMailService_BadFrom_PasswordReset(t *testing.T) {
	m := NewMailService(config.SMTPConfig{
		Host:     "localhost",
		Port:     1,
		User:     "not-an-email",
		Password: "secret",
	})
	if err := m.SendPasswordResetEmail("user@example.com", "tester", "http://x/reset-password?t=1"); err == nil {
		t.Fatal("ожидалась ошибка невалидного отправителя")
	}
}
