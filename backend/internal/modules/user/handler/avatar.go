package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"path"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"cfu-board/internal/modules/user/repository"
	"cfu-board/internal/platform/database"
	"cfu-board/internal/platform/media"
	"cfu-board/internal/platform/middleware"
	"cfu-board/internal/platform/storage"
)

const (
	avatarMaxFileSize = 5 << 20 // 5 МБ — лимит на файл аватара
	avatarSniffLen    = 512     // сколько байт читаем для определения реального типа файла
)

// mediaSpec описывает допустимый тип медиа: список расширений и функция
// проверки «магических байтов» (реального содержимого) файла.
type mediaSpec struct {
	exts   []string
	label  string
	verify func(head []byte) bool
}

var avatarSpec = mediaSpec{
	exts: []string{".jpg", ".jpeg", ".png", ".webp"},
	label: "JPG, PNG, WEBP",
	verify: func(head []byte) bool {
		return bytes.HasPrefix(head, []byte{0xFF, 0xD8, 0xFF}) || // JPEG
			bytes.HasPrefix(head, []byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}) || // PNG
			(len(head) >= 12 && bytes.Equal(head[0:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("WEBP"))) // WEBP
	},
}

// avatarUploadResponse — ответ на успешную загрузку аватара.
type avatarUploadResponse struct {
	Status    string `json:"status"`
	AvatarURL string `json:"avatar_url"`
}

// SetAvatarHandler обрабатывает PATCH /users/me/avatar — загрузку аватара
// текущего пользователя. Требует авторизации.
func SetAvatarHandler(store storage.Storage) http.HandlerFunc {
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

		r.Body = http.MaxBytesReader(w, r.Body, avatarMaxFileSize+1<<20)

		if err := r.ParseMultipartForm(avatarMaxFileSize); err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, "Не удалось обработать форму. Возможно, превышен лимит размера (максимум 5 МБ на файл)")
			return
		}
		defer func() { _ = r.MultipartForm.RemoveAll() }()

		file, header, err := r.FormFile("avatar")
		if err != nil {
			if errors.Is(err, http.ErrMissingFile) {
				middleware.RespondWithError(w, http.StatusBadRequest, "К запросу не приложен файл аватара")
				return
			}
			middleware.RespondWithError(w, http.StatusBadRequest, "Не удалось получить файл аватара")
			return
		}
		defer file.Close()

		if header.Size > avatarMaxFileSize {
			middleware.RespondWithError(w, http.StatusBadRequest, "Размер файла аватара не должен превышать 5 МБ")
			return
		}

		ext := strings.ToLower(path.Ext(header.Filename))
		if !slices.Contains(avatarSpec.exts, ext) {
			middleware.RespondWithError(w, http.StatusBadRequest, fmt.Sprintf("Для аватара разрешены только форматы %s", avatarSpec.label))
			return
		}

		// Читаем начало файла для проверки реального содержимого («магические байты»).
		head := make([]byte, avatarSniffLen)
		n, err := io.ReadFull(file, head)
		if err != nil && err != io.ErrUnexpectedEOF && err != io.EOF {
			middleware.RespondWithError(w, http.StatusBadRequest, fmt.Sprintf("Не удалось прочитать файл аватара: %v", err))
			return
		}
		head = head[:n]
		if !avatarSpec.verify(head) {
			middleware.RespondWithError(w, http.StatusBadRequest, fmt.Sprintf("Содержимое файла аватара не соответствует заявленному расширению %s", ext))
			return
		}

		// Склеиваем уже прочитанное начало с остатком потока.
		rawReader := io.MultiReader(bytes.NewReader(head), file)

		// Сжимаем изображение перед отправкой в S3.
		var uploadReader io.Reader = rawReader
		uploadSize := header.Size
		uploadExt := ext

		compressedR, cSize, cExt, err := media.CompressImage(rawReader, ext)
		if err != nil {
			slog.Warn("ошибка при сжатии аватара, используется оригинал", "user_id", userID, "error", err)
		} else {
			uploadReader = compressedR
			uploadSize = cSize
			uploadExt = cExt
		}

		if uploadSize > avatarMaxFileSize {
			middleware.RespondWithError(w, http.StatusBadRequest, "Размер сжатого аватара превышает 5 МБ")
			return
		}

		key := fmt.Sprintf("avatars/%d_%d%s", userID, time.Now().UnixNano(), uploadExt)

		url, err := store.Save(r.Context(), key, uploadReader, uploadSize, middleware.ContentTypeForExt(uploadExt))
		if err != nil {
			slog.Error("не удалось сохранить аватар в хранилище", "user_id", userID, "error", err)
			middleware.RespondWithError(w, http.StatusInternalServerError, "Не удалось сохранить аватар")
			return
		}

		dbCtx, cancel := context.WithTimeout(r.Context(), middleware.DbOpTimeout)
		defer cancel()

		userRepo := repository.NewUserRepository(database.GlobalPool)
		user, err := userRepo.GetByID(dbCtx, userID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				middleware.RespondWithError(w, http.StatusNotFound, "Пользователь не найден")
				return
			}
			slog.Error("не удалось загрузить пользователя при обновлении аватара", "user_id", userID, "error", err)
			middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при обновлении аватара")
			return
		}

		// Удаляем старый аватар из хранилища (best-effort, в фоне).
		if user.AvatarURL != "" {
			go func() {
				delCtx, delCancel := context.WithTimeout(context.Background(), 30*time.Second)
				defer delCancel()
				if err := store.Delete(delCtx, user.AvatarURL); err != nil {
					slog.Warn("не удалось удалить старый аватар", "user_id", userID, "url", user.AvatarURL, "error", err)
				}
			}()
		}

		if err := userRepo.UpdateAvatarURL(dbCtx, userID, url); err != nil {
			slog.Error("не удалось обновить URL аватара в БД", "user_id", userID, "error", err)
			// Пытаемся удалить только что загруженный файл, чтобы не мусорить в S3.
			go func() {
				delCtx, delCancel := context.WithTimeout(context.Background(), 30*time.Second)
				defer delCancel()
				if derr := store.Delete(delCtx, url); derr != nil {
					slog.Warn("не удалось удалить загруженный аватар после ошибки БД", "user_id", userID, "url", url, "error", derr)
				}
			}()
			middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при обновлении аватара")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(avatarUploadResponse{
			Status:    "success",
			AvatarURL: url,
		})
	}
}
