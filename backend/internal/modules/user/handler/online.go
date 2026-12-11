package handler

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"cfu-board/internal/modules/user/repository"
	"cfu-board/internal/platform/database"
	"cfu-board/internal/platform/middleware"
)

// onlineWindow — пользователь считается «на сайте», если был активен в этом
// окне (поле last_seen обновляется OnlineTrackingMiddleware при активности).
const onlineWindow = 5 * time.Minute
const onlineLimit = 40

// OnlineUser — сокращённое представление пользователя для списка «сейчас на сайте».
// Без приватных полей (email, хеш пароля).
type OnlineUser struct {
	ID         int       `json:"id"`
	Username   string    `json:"username"`
	AvatarURL  string    `json:"avatar_url"`
	IsVerified bool      `json:"is_verified"`
}

// GetOnlineUsersHandler обрабатывает GET /users/online — список пользователей,
// бывших активны на сайте за последние onlineWindow. Доступен без авторизации.
func GetOnlineUsersHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()

		users, err := repository.NewUserRepository(database.GlobalPool).GetOnlineUsers(
			ctx,
			time.Now().Add(-onlineWindow),
			onlineLimit,
		)
		if err != nil {
			slog.Error("не удалось загрузить онлайн-пользователей", "error", err)
			middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при загрузке онлайн-пользователей")
			return
		}

		online := make([]OnlineUser, 0, len(users))
		for _, u := range users {
			online = append(online, OnlineUser{
				ID:         u.ID,
				Username:   u.Username,
				AvatarURL:  u.AvatarURL,
				IsVerified: u.IsVerified,
			})
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(online)
	}
}
