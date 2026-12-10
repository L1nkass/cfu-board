package handler

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"cfu-board/internal/modules/auth/service"
	"cfu-board/internal/platform/middleware"
)

// Входные структуры (DTO) для работы с фронтендом
type RegisterInput struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Email    string `json:"email"`
}

// ResendVerificationInput — входные данные для повторной отправки письма.
type ResendVerificationInput struct {
	Email string `json:"email"`
}

// ChangeEmailInput — входные данные для смены email текущего пользователя.
type ChangeEmailInput struct {
	Email string `json:"email"`
}

// ForgotPasswordInput — входные данные для запроса восстановления пароля.
type ForgotPasswordInput struct {
	Email string `json:"email"`
}

// ResetPasswordInput — входные данные для сброса пароля по токену из письма.
type ResetPasswordInput struct {
	Token    string `json:"token"`
	Password string `json:"password"`
}

type LoginInput struct {
	Login    string `json:"login"`
	Password string `json:"password"`
}

// RefreshInput — входные данные для обновления токенов.
type RefreshInput struct {
	RefreshToken string `json:"refresh_token"`
}

// LogoutInput — входные данные для выхода из системы.
type LogoutInput struct {
	RefreshToken string `json:"refresh_token"`
}

type JSONSuccess struct {
	Message string `json:"message"`
}

type JSONError struct {
	Error string `json:"error"`
}

// RespondWithError отправляет стандартизированную JSON ошибку
func RespondWithError(w http.ResponseWriter, code int, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(JSONError{Error: message})
}

// RegisterHandler обрабатывает POST-запрос на создание аккаунта
func RegisterHandler(authService *service.AuthService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1048576)

		var input RegisterInput
		err := json.NewDecoder(r.Body).Decode(&input)
		if err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, "Некорректный формат JSON или превышен лимит 1MB")
			return
		}

		err = authService.Register(r.Context(), input.Username, input.Email, input.Password)
		if err != nil {
			switch {
			case errors.Is(err, service.ErrInvalidInput),
				errors.Is(err, service.ErrUsernameLength),
				errors.Is(err, service.ErrUsernameChars),
				errors.Is(err, service.ErrEmailTooLong),
				errors.Is(err, service.ErrEmailInvalid),
				errors.Is(err, service.ErrPasswordLength):
				middleware.RespondWithError(w, http.StatusBadRequest, err.Error())

			case errors.Is(err, service.ErrUsernameTaken),
				errors.Is(err, service.ErrEmailRegistered):
				middleware.RespondWithError(w, http.StatusConflict, err.Error())

			default:
				middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при регистрации")
			}
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(JSONSuccess{Message: "Пользователь успешно зарегистрирован"})
	}
}

// LoginHandler обрабатывает POST-запрос на аутентификацию и выдает токен
func LoginHandler(authService *service.AuthService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1048576)

		var input LoginInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, "Некорректный формат JSON")
			return
		}

		result, err := authService.Login(r.Context(), input.Login, input.Password)
		if err != nil {
			switch {
			case errors.Is(err, service.ErrAuthFailed):
				middleware.RespondWithError(w, http.StatusUnauthorized, err.Error())
			case errors.Is(err, service.ErrInvalidInput):
				middleware.RespondWithError(w, http.StatusBadRequest, err.Error())
			default:
				middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при авторизации")
			}
			return
		}

		slog.Info("пользователь вошел в систему", "username", result.Username)

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)

		json.NewEncoder(w).Encode(map[string]any{
			"message":       "Авторизация прошла успешно",
			"access_token":  result.AccessToken,
			"refresh_token": result.RefreshToken,
			"user": map[string]any{
				"id":          result.UserID,
				"username":    result.Username,
				"email":       result.Email,
				"is_verified": result.IsVerified,
			},
		})
	}
}

// RefreshHandler обрабатывает POST /refresh: по действующему refresh-токену
// выдаёт новую пару (access + refresh) с ротацией старого токена.
func RefreshHandler(authService *service.AuthService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1048576)

		var input RefreshInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, "Некорректный формат JSON")
			return
		}

		result, err := authService.Refresh(r.Context(), input.RefreshToken)
		if err != nil {
			switch {
			case errors.Is(err, service.ErrTokenInvalid):
				middleware.RespondWithError(w, http.StatusUnauthorized, "Refresh-токен недействителен")
			case errors.Is(err, service.ErrTokenExpired):
				middleware.RespondWithError(w, http.StatusUnauthorized, "Срок действия refresh-токена истёк, войдите заново")
			case errors.Is(err, service.ErrInvalidInput):
				middleware.RespondWithError(w, http.StatusBadRequest, err.Error())
			default:
				middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при обновлении токенов")
			}
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]any{
			"access_token":  result.AccessToken,
			"refresh_token": result.RefreshToken,
		})
	}
}

// LogoutHandler обрабатывает POST /logout: отзывает предъявленный refresh-токен.
func LogoutHandler(authService *service.AuthService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1048576)

		var input LogoutInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, "Некорректный формат JSON")
			return
		}

		if err := authService.Logout(r.Context(), input.RefreshToken); err != nil {
			switch {
			case errors.Is(err, service.ErrInvalidInput):
				middleware.RespondWithError(w, http.StatusBadRequest, err.Error())
			default:
				middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при выходе")
			}
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(JSONSuccess{Message: "Выход выполнен успешно"})
	}
}

// VerifyHandler обрабатывает GET-запрос подтверждения почты из ссылки
func VerifyHandler(authService *service.AuthService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		tokenParam := r.URL.Query().Get("token")
		if tokenParam == "" {
			middleware.RespondWithError(w, http.StatusBadRequest, "Токен верификации отсутствует")
			return
		}

		err := authService.VerifyEmail(r.Context(), tokenParam)
		if err != nil {
			switch {
			case errors.Is(err, service.ErrTokenInvalid):
				middleware.RespondWithError(w, http.StatusBadRequest, "Ссылка недействительна")
			case errors.Is(err, service.ErrTokenAlreadyUsed):
				middleware.RespondWithError(w, http.StatusBadRequest, "Ссылка уже была использована")
			case errors.Is(err, service.ErrTokenExpired):
				middleware.RespondWithError(w, http.StatusBadRequest, "Срок действия ссылки истёк, запросите новую")
			case errors.Is(err, service.ErrUserNotFound):
				middleware.RespondWithError(w, http.StatusNotFound, err.Error())
			case errors.Is(err, service.ErrAlreadyVerified):
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusOK)
				json.NewEncoder(w).Encode(JSONSuccess{Message: err.Error()})
			default:
				middleware.RespondWithError(w, http.StatusInternalServerError, "Не удалось подтвердить аккаунт")
			}
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(JSONSuccess{Message: "Ваш аккаунт успешно подтвержден! Теперь вы можете войти."})
	}
}

// ResendVerificationHandler обрабатывает POST /resend-verification: повторно
// отправляет письмо подтверждения по email. Отвечает нейтрально (не раскрывает,
// существует ли адрес), защищён cooldown'ом и лимитом на стороне сервиса.
func ResendVerificationHandler(authService *service.AuthService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1048576)

		var input ResendVerificationInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, "Некорректный формат JSON")
			return
		}

		if err := authService.ResendVerification(r.Context(), input.Email); err != nil {
			switch {
			case errors.Is(err, service.ErrInvalidInput):
				middleware.RespondWithError(w, http.StatusBadRequest, err.Error())
			default:
				middleware.RespondWithError(w, http.StatusInternalServerError, "Не удалось отправить письмо, попробуйте позже")
			}
			return
		}

		// Нейтральный ответ, чтобы не раскрывать статус адреса.
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(JSONSuccess{
			Message: "Если аккаунт с таким email существует и не подтверждён, письмо отправлено",
		})
	}
}

// ChangeEmailHandler обрабатывает PATCH /users/me/email: меняет email текущего
// пользователя. Новый адрес становится unverified — на него отправляется письмо
// для подтверждения. Доступно только авторизованному пользователю.
func ChangeEmailHandler(authService *service.AuthService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPatch {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		userID, ok := r.Context().Value(middleware.UserIDKey).(int)
		if !ok {
			middleware.RespondWithError(w, http.StatusUnauthorized, "Требуется авторизация")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1048576)

		var input ChangeEmailInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, "Некорректный формат JSON")
			return
		}

		if err := authService.ChangeEmail(r.Context(), userID, input.Email); err != nil {
			switch {
			case errors.Is(err, service.ErrInvalidInput),
				errors.Is(err, service.ErrEmailTooLong),
				errors.Is(err, service.ErrEmailInvalid):
				middleware.RespondWithError(w, http.StatusBadRequest, err.Error())
			case errors.Is(err, service.ErrEmailRegistered):
				middleware.RespondWithError(w, http.StatusBadRequest, "Этот email уже используется или совпадает с текущим")
			case errors.Is(err, service.ErrUserNotFound):
				middleware.RespondWithError(w, http.StatusNotFound, "Пользователь не найден")
			default:
				middleware.RespondWithError(w, http.StatusInternalServerError, "Не удалось изменить email, попробуйте позже")
			}
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(JSONSuccess{
			Message: "Email изменён. Подтвердите новый адрес — письмо отправлено на указанную почту",
		})
	}
}

// ForgotPasswordHandler обрабатывает POST /forgot-password: инициирует
// восстановление пароля по email. Отвечает нейтрально (не раскрывает,
// существует ли адрес), защищён cooldown'ом и лимитом на стороне сервиса.
func ForgotPasswordHandler(authService *service.AuthService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1048576)

		var input ForgotPasswordInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, "Некорректный формат JSON")
			return
		}

		if err := authService.ForgotPassword(r.Context(), input.Email); err != nil {
			switch {
			case errors.Is(err, service.ErrInvalidInput):
				middleware.RespondWithError(w, http.StatusBadRequest, err.Error())
			default:
				middleware.RespondWithError(w, http.StatusInternalServerError, "Не удалось отправить письмо, попробуйте позже")
			}
			return
		}

		// Нейтральный ответ, чтобы не раскрывать статус адреса.
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(JSONSuccess{
			Message: "Если аккаунт с таким email существует, письмо со ссылкой для восстановления пароля отправлено",
		})
	}
}

// ResetPasswordHandler обрабатывает POST /reset-password: сбрасывает пароль
// по токену из письма.
func ResetPasswordHandler(authService *service.AuthService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1048576)

		var input ResetPasswordInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, "Некорректный формат JSON")
			return
		}

		if err := authService.ResetPassword(r.Context(), input.Token, input.Password); err != nil {
			switch {
			case errors.Is(err, service.ErrResetTokenInvalid):
				middleware.RespondWithError(w, http.StatusBadRequest, "Ссылка для восстановления недействительна")
			case errors.Is(err, service.ErrResetTokenExpired):
				middleware.RespondWithError(w, http.StatusBadRequest, "Срок действия ссылки истёк, запросите новый")
			case errors.Is(err, service.ErrResetTokenAlreadyUsed):
				middleware.RespondWithError(w, http.StatusBadRequest, "Ссылка для восстановления уже была использована")
			case errors.Is(err, service.ErrPasswordLength):
				middleware.RespondWithError(w, http.StatusBadRequest, err.Error())
			case errors.Is(err, service.ErrUserNotFound):
				middleware.RespondWithError(w, http.StatusNotFound, err.Error())
			default:
				middleware.RespondWithError(w, http.StatusInternalServerError, "Не удалось сбросить пароль")
			}
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(JSONSuccess{Message: "Пароль успешно изменён. Теперь вы можете войти с новым паролем."})
	}
}
