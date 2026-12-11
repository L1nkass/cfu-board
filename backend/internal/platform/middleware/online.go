package middleware

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// onlineRefreshInterval — не обновляем last_seen чаще одного раза в эту
// величину, чтобы не молотить БД на каждом запросе пользователя.
const onlineRefreshInterval = time.Minute

// OnlineTrackingMiddleware обновляет last_seen авторизованного пользователя
// (по access-токену в заголовке Authorization), если его последняя активность
// была больше onlineRefreshInterval назад. Используется для блока «Кто сейчас
// на сайте». Без токена или с невалидным токеном — просто пропускаем запрос
// дальше, пусть соответствующий auth-хендлер сам разберётся с 401.
func OnlineTrackingMiddleware(jwtSecret []byte, pool *pgxpool.Pool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			authHeader := r.Header.Get("Authorization")
			if authHeader == "" {
				next.ServeHTTP(w, r)
				return
			}

			userID, err := userIDFromBearerToken(authHeader, jwtSecret)
			if err != nil {
				next.ServeHTTP(w, r)
				return
			}

			ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
			defer cancel()

			_, err = pool.Exec(ctx, `
				UPDATE users
				SET last_seen = NOW()
				WHERE id = $1
				  AND (last_seen IS NULL OR last_seen < NOW() - interval '1 minute')
			`, userID)
			if err != nil {
				slog.Error("не удалось обновить last_seen пользователя", "user_id", userID, "error", err)
			}

			next.ServeHTTP(w, r)
		})
	}
}
