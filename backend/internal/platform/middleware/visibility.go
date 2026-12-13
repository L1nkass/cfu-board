package middleware

import (
	"context"
	"errors"
	"log/slog"
	"net/http"

	"github.com/jackc/pgx/v5"

	"cfu-board/internal/models"
	"cfu-board/internal/modules/post/repository"
)

// LoadVisiblePost загружает пост и применяет правило видимости:
// одобренные посты видят все, pending/rejected — только автор.
// Чужим отдаём 404, чтобы не подтверждать существование скрытой публикации.
func LoadVisiblePost(
	w http.ResponseWriter,
	repo *repository.Repository,
	ctx context.Context,
	postID, viewerID int,
) (*models.Post, bool) {
	post, err := repo.GetPostByID(ctx, postID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			RespondWithError(w, http.StatusNotFound, "Публикация не найдена")
			return nil, false
		}
		slog.Error("не удалось загрузить публикацию", "post_id", postID, "error", err)
		RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при загрузке публикации")
		return nil, false
	}
	if !post.IsVisibleToViewer(viewerID) {
		// Администратор имеет право открыть публикацию любого статуса модерации
		// (необходимо для раздела модерации).
		isAdmin, err := repo.IsAdmin(ctx, viewerID)
		if err != nil {
			slog.Error("не удалось проверить права администратора", "user_id", viewerID, "error", err)
			RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при проверке прав")
			return nil, false
		}
		if !isAdmin {
			RespondWithError(w, http.StatusNotFound, "Публикация не найдена")
			return nil, false
		}
	}
	return post, true
}
