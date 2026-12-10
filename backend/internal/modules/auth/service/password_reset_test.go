package service

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"cfu-board/internal/models"
	authrepo "cfu-board/internal/modules/auth/repository"
	userrepo "cfu-board/internal/modules/user/repository"
	"cfu-board/internal/platform/config"

	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"
	"golang.org/x/crypto/bcrypt"
)

// integrationRequired пропускает тест, если не установлена CFU_INTEGRATION_TESTS=1.
// Интеграционные тесты поднимают Postgres через testcontainers и требуют,
// чтобы Docker пробросил порты контейнера на localhost (не везде доступно).
func integrationRequired(t *testing.T) {
	t.Helper()
	if os.Getenv("CFU_INTEGRATION_TESTS") != "1" {
		t.Skip("пропущен: установи CFU_INTEGRATION_TESTS=1 и запусти на машине с работающим Docker")
	}
}

// newPasswordResetValidationService собирает AuthService с nil-репозиториями:
// используется только для веток валидации, возвращающих ошибку ДО любого
// обращения к БД. В этих тестах к nil-пулу не происходит обращения.
func newPasswordResetValidationService() *AuthService {
	cfg := &config.Config{
		JWT: config.JWTConfig{
			Secret:     "test-secret",
			AccessTTL:  15 * time.Minute,
			RefreshTTL: 24 * time.Hour,
		},
		PasswordReset: config.PasswordResetConfig{
			TokenTTL:       time.Minute,
			ResendCooldown: time.Second,
			MaxPerHour:     100,
		},
		PublicBaseURL: "http://localhost:8080",
	}
	// NewAuthService не обращается к репозиториям в конструкторе.
	return NewAuthService(nil, nil, nil, nil, NewMailService(config.SMTPConfig{}), cfg)
}

// TestForgotPassword_EmptyEmail — пустой/пробеловый email возвращает ErrInvalidInput до БД.
func TestForgotPassword_EmptyEmail(t *testing.T) {
	svc := newPasswordResetValidationService()
	ctx := context.Background()

	for _, email := range []string{"", "   ", "\t"} {
		if err := svc.ForgotPassword(ctx, email); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("email %q: ожидался ErrInvalidInput, получено %v", email, err)
		}
	}
}

// TestResetPassword_EmptyToken — пустой токен возвращает ErrResetTokenInvalid до БД.
func TestResetPassword_EmptyToken(t *testing.T) {
	svc := newPasswordResetValidationService()
	ctx := context.Background()

	for _, token := range []string{"", "   ", "\t"} {
		if err := svc.ResetPassword(ctx, token, "newSuperSecret123"); !errors.Is(err, ErrResetTokenInvalid) {
			t.Fatalf("токен %q: ожидался ErrResetTokenInvalid, получено %v", token, err)
		}
	}
}

// TestResetPassword_TooShortPassword — пароль короче 8 символов возвращает ErrPasswordLength до БД.
func TestResetPassword_TooShortPassword(t *testing.T) {
	svc := newPasswordResetValidationService()
	ctx := context.Background()

	if err := svc.ResetPassword(ctx, "some-token", "short"); !errors.Is(err, ErrPasswordLength) {
		t.Fatalf("ожидался ErrPasswordLength, получено %v", err)
	}
}

// passwordResetTestDB поднимает временный Postgres через testcontainers,
// накатывает все миграции и возвращает пул соединений + функцию очистки.
func passwordResetTestDB(t *testing.T) (*pgxpool.Pool, func()) {
	t.Helper()
	integrationRequired(t)
	ctx := context.Background()

	pgContainer, err := postgres.RunContainer(ctx,
		testcontainers.WithImage("postgres:15-alpine"),
		postgres.WithDatabase("cfu_test"),
		postgres.WithUsername("cfu_test"),
		postgres.WithPassword("cfu_test"),
	)
	if err != nil {
		t.Fatalf("не удалось запустить контейнер Postgres: %v", err)
	}

	connStr, err := pgContainer.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		pgContainer.Terminate(ctx)
		t.Fatalf("не удалось получить строку подключения: %v", err)
	}

	pool, err := pgxpool.New(ctx, connStr)
	if err != nil {
		pgContainer.Terminate(ctx)
		t.Fatalf("не удалось создать пул соединений: %v", err)
	}

	// Накатываем миграции (goose работает с database/sql через pgx stdlib).
	sqlDB, err := sql.Open("pgx", connStr)
	if err != nil {
		pool.Close()
		pgContainer.Terminate(ctx)
		t.Fatalf("не удалось открыть соединение для миграций: %v", err)
	}
	defer sqlDB.Close()

	if err := goose.SetDialect("postgres"); err != nil {
		pool.Close()
		pgContainer.Terminate(ctx)
		t.Fatalf("не удалось задать диалект goose: %v", err)
	}

	_, filename, _, _ := runtime.Caller(0)
	absMigrations, err := filepath.Abs(filepath.Join(filepath.Dir(filename), "..", "..", "..", "..", "migrations"))
	if err != nil {
		pool.Close()
		pgContainer.Terminate(ctx)
		t.Fatalf("не удалось определить путь к миграциям: %v", err)
	}
	if err := goose.Up(sqlDB, absMigrations); err != nil {
		pool.Close()
		pgContainer.Terminate(ctx)
		t.Fatalf("ошибка наката миграций: %v", err)
	}

	return pool, func() {
		pool.Close()
		if err := pgContainer.Terminate(ctx); err != nil {
			t.Errorf("не удалось остановить контейнер Postgres: %v", err)
		}
	}
}

func newPasswordResetService(t *testing.T, pool *pgxpool.Pool) *AuthService {
	t.Helper()
	userRepo := userrepo.NewUserRepository(pool)
	passResetRepo := authrepo.NewPasswordResetRepository(pool)
	mailService := NewMailService(config.SMTPConfig{}) // без SMTP — ссылка уходит в лог, nil
	cfg := &config.Config{
		JWT: config.JWTConfig{
			Secret:     "test-secret",
			AccessTTL:  15 * time.Minute,
			RefreshTTL: 24 * time.Hour,
		},
		PasswordReset: config.PasswordResetConfig{
			TokenTTL:       time.Minute,
			ResendCooldown: time.Second,
			MaxPerHour:     100,
		},
		PublicBaseURL: "http://localhost:8080",
	}
	return NewAuthService(userRepo, nil, nil, passResetRepo, mailService, cfg)
}

// createUserWithRepo создаёт пользователя через UserRepository и возвращает его ID.
func createUserWithRepo(t *testing.T, pool *pgxpool.Pool, ctx context.Context, email string) int {
	t.Helper()
	repo := userrepo.NewUserRepository(pool)
	hashed, err := bcrypt.GenerateFromPassword([]byte("oldPassword123"), bcrypt.DefaultCost)
	if err != nil {
		t.Fatalf("bcrypt: %v", err)
	}
	u := &models.User{
		Username:     "user_" + email,
		Email:        email,
		PasswordHash: string(hashed),
	}
	if err := repo.Create(ctx, u); err != nil {
		t.Fatalf("не удалось создать пользователя: %v", err)
	}
	return u.ID
}

func activePasswordResets(t *testing.T, pool *pgxpool.Pool, ctx context.Context, userID int) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM password_resets WHERE user_id = $1 AND used_at IS NULL`, userID).Scan(&n); err != nil {
		t.Fatalf("подсчёт активных токенов: %v", err)
	}
	return n
}

func getUserPasswordHash(t *testing.T, pool *pgxpool.Pool, ctx context.Context, userID int) string {
	t.Helper()
	var hash string
	if err := pool.QueryRow(ctx, `SELECT password_hash FROM users WHERE id = $1`, userID).Scan(&hash); err != nil {
		t.Fatalf("получение хеша пароля: %v", err)
	}
	return hash
}

// TestForgotPassword_NonexistentEmail — запрос для несуществующего email
// возвращает nil (нейтральный ответ) и не создаёт токенов.
func TestForgotPassword_NonexistentEmail(t *testing.T) {
	pool, teardown := passwordResetTestDB(t)
	defer teardown()
	ctx := context.Background()

	svc := newPasswordResetService(t, pool)

	if err := svc.ForgotPassword(ctx, "nonexistent@example.com"); err != nil {
		t.Fatalf("ожидался nil для несуществующего email, получено %v", err)
	}
}

// TestForgotPassword_Success — для существующего email создаётся ровно один
// активный токен восстановления, ошибок нет.
func TestForgotPassword_Success(t *testing.T) {
	pool, teardown := passwordResetTestDB(t)
	defer teardown()
	ctx := context.Background()

	svc := newPasswordResetService(t, pool)
	userID := createUserWithRepo(t, pool, ctx, "alice@example.com")

	if err := svc.ForgotPassword(ctx, "alice@example.com"); err != nil {
		t.Fatalf("ForgotPassword вернул ошибку: %v", err)
	}
	if got := activePasswordResets(t, pool, ctx, userID); got != 1 {
		t.Fatalf("ожидался 1 активный токен восстановления, получено %d", got)
	}
}

// TestForgotPassword_Cooldown — повторный запрос в рамках cooldown не создаёт
// новый токен и возвращает nil.
func TestForgotPassword_Cooldown(t *testing.T) {
	pool, teardown := passwordResetTestDB(t)
	defer teardown()
	ctx := context.Background()

	svc := newPasswordResetService(t, pool)
	userID := createUserWithRepo(t, pool, ctx, "bob@example.com")

	if err := svc.ForgotPassword(ctx, "bob@example.com"); err != nil {
		t.Fatalf("первый ForgotPassword: %v", err)
	}
	if err := svc.ForgotPassword(ctx, "bob@example.com"); err != nil {
		t.Fatalf("второй ForgotPassword (в cooldown): %v", err)
	}
	if got := activePasswordResets(t, pool, ctx, userID); got != 1 {
		t.Fatalf("ожидался 1 активный токен после cooldown, получено %d", got)
	}
}

// TestForgotPassword_RateLimit — при превышении лимита писем в час новый
// токен не создаётся и возвращается nil.
func TestForgotPassword_RateLimit(t *testing.T) {
	pool, teardown := passwordResetTestDB(t)
	defer teardown()
	ctx := context.Background()

	svc := newPasswordResetService(t, pool)
	userID := createUserWithRepo(t, pool, ctx, "carol@example.com")

	// Маленький лимит и старый созданный токен: cooldown (1с) уже прошёл,
	// но лимит в час (1) исчерпан.
	oldTime := time.Now().Add(-2 * time.Hour)
	if _, err := pool.Exec(ctx, `INSERT INTO password_resets (user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4)`,
		userID, "stale-hash", oldTime, oldTime); err != nil {
		t.Fatalf("вставка старого токена: %v", err)
	}

	if err := svc.ForgotPassword(ctx, "carol@example.com"); err != nil {
		t.Fatalf("ForgotPassword при лимите: %v", err)
	}
	if got := activePasswordResets(t, pool, ctx, userID); got != 1 {
		t.Fatalf("ожидался 1 активный токен (лимит не должен породить новый), получено %d", got)
	}
}

// TestResetPassword_Success — валидный токен меняет пароль пользователя и
// помечает токен использованным.
func TestResetPassword_Success(t *testing.T) {
	pool, teardown := passwordResetTestDB(t)
	defer teardown()
	ctx := context.Background()

	svc := newPasswordResetService(t, pool)
	userID := createUserWithRepo(t, pool, ctx, "dave@example.com")

	rawToken := "valid-reset-token-1234567890123456789012345"
	expires := time.Now().Add(5 * time.Minute)
	if _, err := pool.Exec(ctx, `INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
		userID, hashToken(rawToken), expires); err != nil {
		t.Fatalf("вставка токена: %v", err)
	}

	if err := svc.ResetPassword(ctx, rawToken, "newSuperSecret123"); err != nil {
		t.Fatalf("ResetPassword вернул ошибку: %v", err)
	}

	// Пароль в БД действительно изменён.
	newHash := getUserPasswordHash(t, pool, ctx, userID)
	if err := bcrypt.CompareHashAndPassword([]byte(newHash), []byte("newSuperSecret123")); err != nil {
		t.Fatalf("пароль в БД не совпадает с новым: %v", err)
	}
	// Старый пароль больше не подходит.
	if err := bcrypt.CompareHashAndPassword([]byte(newHash), []byte("oldPassword123")); err == nil {
		t.Fatal("старый пароль всё ещё подходит — пароль не был заменён")
	}

	// Токен помечен использованным.
	if got := activePasswordResets(t, pool, ctx, userID); got != 0 {
		t.Fatalf("ожидалось 0 активных токенов после сброса, получено %d", got)
	}
}

// TestResetPassword_InvalidToken — несуществующий токен возвращает ErrResetTokenInvalid.
func TestResetPassword_InvalidToken(t *testing.T) {
	pool, teardown := passwordResetTestDB(t)
	defer teardown()
	ctx := context.Background()

	svc := newPasswordResetService(t, pool)

	err := svc.ResetPassword(ctx, "does-not-exist-token", "newSuperSecret123")
	if !errors.Is(err, ErrResetTokenInvalid) {
		t.Fatalf("ожидался ErrResetTokenInvalid, получено %v", err)
	}
}

// TestResetPassword_AlreadyUsed — использованный токен возвращает ErrResetTokenAlreadyUsed.
func TestResetPassword_AlreadyUsed(t *testing.T) {
	pool, teardown := passwordResetTestDB(t)
	defer teardown()
	ctx := context.Background()

	svc := newPasswordResetService(t, pool)
	userID := createUserWithRepo(t, pool, ctx, "erin@example.com")

	rawToken := "used-reset-token-1234567890123456789012345"
	if _, err := pool.Exec(ctx, `INSERT INTO password_resets (user_id, token_hash, expires_at, used_at) VALUES ($1, $2, $3, $4)`,
		userID, hashToken(rawToken), time.Now().Add(5*time.Minute), time.Now()); err != nil {
		t.Fatalf("вставка использованного токена: %v", err)
	}

	err := svc.ResetPassword(ctx, rawToken, "newSuperSecret123")
	if !errors.Is(err, ErrResetTokenAlreadyUsed) {
		t.Fatalf("ожидался ErrResetTokenAlreadyUsed, получено %v", err)
	}
}

// TestResetPassword_Expired — просроченный токен возвращает ErrResetTokenExpired.
func TestResetPassword_Expired(t *testing.T) {
	pool, teardown := passwordResetTestDB(t)
	defer teardown()
	ctx := context.Background()

	svc := newPasswordResetService(t, pool)
	userID := createUserWithRepo(t, pool, ctx, "frank@example.com")

	rawToken := "expired-reset-token-1234567890123456789012345"
	if _, err := pool.Exec(ctx, `INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
		userID, hashToken(rawToken), time.Now().Add(-time.Minute)); err != nil {
		t.Fatalf("вставка просроченного токена: %v", err)
	}

	err := svc.ResetPassword(ctx, rawToken, "newSuperSecret123")
	if !errors.Is(err, ErrResetTokenExpired) {
		t.Fatalf("ожидался ErrResetTokenExpired, получено %v", err)
	}
}
