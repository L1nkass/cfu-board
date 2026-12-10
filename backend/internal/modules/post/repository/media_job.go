package repository

import (
	"context"
	"database/sql"

	"cfu-board/internal/models"
)

// CreateMediaJob создаёт (или перезапускает) задачу обработки медиа для поста.
// На один пост — одна задача: повторная загрузка медиа перезаписывает её и
// сбрасывает счётчик попыток. Возвращает ID задачи.
func (r *Repository) CreateMediaJob(ctx context.Context, job models.MediaJob) (int, error) {
	query := `INSERT INTO media_jobs
			(post_id, author_id, image_path, image_ext, video_path, video_ext, status)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		ON CONFLICT (post_id) DO UPDATE SET
			author_id = EXCLUDED.author_id,
			image_path = EXCLUDED.image_path,
			image_ext = EXCLUDED.image_ext,
			video_path = EXCLUDED.video_path,
			video_ext = EXCLUDED.video_ext,
			status = EXCLUDED.status,
			attempts = 0,
			last_error = NULL,
			updated_at = NOW()
		RETURNING id`
	var id int
	err := r.pool.QueryRow(ctx, query,
		job.PostID, job.AuthorID,
		job.ImagePath, job.ImageExt,
		job.VideoPath, job.VideoExt,
		models.MediaJobQueued,
	).Scan(&id)
	return id, err
}

// scanMediaJob сканирует одну строку media_jobs в модель.
func scanMediaJob(row interface{ Scan(...any) error }) (*models.MediaJob, error) {
	var (
		j       models.MediaJob
		lastErr sql.NullString
	)
	if err := row.Scan(
		&j.ID, &j.PostID, &j.AuthorID,
		&j.ImagePath, &j.ImageExt, &j.VideoPath, &j.VideoExt,
		&j.Status, &j.Attempts, &lastErr,
		&j.CreatedAt, &j.UpdatedAt,
	); err != nil {
		return nil, err
	}
	j.LastError = lastErr.String
	return &j, nil
}

const mediaJobSelect = `SELECT id, post_id, author_id,
		image_path, image_ext, video_path, video_ext,
		status, attempts, last_error, created_at, updated_at
	FROM media_jobs`

// GetMediaJob загружает задачу по ID. Возвращает pgx.ErrNoRows, если задачи нет
// (например, пост удалили — задача удаляется каскадом).
func (r *Repository) GetMediaJob(ctx context.Context, id int) (*models.MediaJob, error) {
	return scanMediaJob(r.pool.QueryRow(ctx, mediaJobSelect+` WHERE id = $1`, id))
}

// GetMediaJobByPostID загружает задачу обработки медиа для поста.
func (r *Repository) GetMediaJobByPostID(ctx context.Context, postID int) (*models.MediaJob, error) {
	return scanMediaJob(r.pool.QueryRow(ctx, mediaJobSelect+` WHERE post_id = $1`, postID))
}

// UpdateMediaJobStatus обновляет статус задачи, число попыток и текст ошибки.
func (r *Repository) UpdateMediaJobStatus(ctx context.Context, id int, status string, attempts int, lastError string) error {
	query := `UPDATE media_jobs
		SET status = $1, attempts = $2, last_error = $3, updated_at = NOW()
		WHERE id = $4`
	var errParam any
	if lastError != "" {
		errParam = lastError
	}
	_, err := r.pool.Exec(ctx, query, status, attempts, errParam, id)
	return err
}

// UpdateMediaJobFiles сохраняет оставшиеся необработанные файлы задачи.
// Пустые пути означают, что соответствующая часть уже успешно обработана.
func (r *Repository) UpdateMediaJobFiles(ctx context.Context, id int, imagePath, imageExt, videoPath, videoExt string) error {
	query := `UPDATE media_jobs
		SET image_path = $1, image_ext = $2, video_path = $3, video_ext = $4, updated_at = NOW()
		WHERE id = $5`
	_, err := r.pool.Exec(ctx, query, imagePath, imageExt, videoPath, videoExt, id)
	return err
}

// ResetFailedMediaJob сбрасывает задачу со статуса failed обратно в queued с
// попытками = 0 и пустой ошибкой, чтобы воркер мог взять её в работу повторно.
// Возвращает false, если задачи с таким ID не нашлось или она не в статусе failed.
func (r *Repository) ResetFailedMediaJob(ctx context.Context, id int) (bool, error) {
	query := `UPDATE media_jobs
		SET status = $1, attempts = 0, last_error = NULL, updated_at = NOW()
		WHERE id = $2 AND status = $3`
	res, err := r.pool.Exec(ctx, query, models.MediaJobQueued, id, models.MediaJobFailed)
	if err != nil {
		return false, err
	}
	return res.RowsAffected() > 0, nil
}

// ListQueuedMediaJobIDs возвращает ID задач, ожидающих обработки (старые сверху).
func (r *Repository) ListQueuedMediaJobIDs(ctx context.Context, limit int) ([]int, error) {
	query := `SELECT id FROM media_jobs
		WHERE status = $1
		ORDER BY created_at ASC, id ASC
		LIMIT $2`
	rows, err := r.pool.Query(ctx, query, models.MediaJobQueued, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	ids := make([]int, 0)
	for rows.Next() {
		var id int
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// RequeueStuckMediaJobs переводит «зависшие» в processing задачи обратно в
// queued. Вызывается на старте воркера: если сервер упал во время обработки,
// задачи не должны остаться в вечном processing.
func (r *Repository) RequeueStuckMediaJobs(ctx context.Context) error {
	query := `UPDATE media_jobs
		SET status = $1, updated_at = NOW()
		WHERE status = $2`
	_, err := r.pool.Exec(ctx, query, models.MediaJobQueued, models.MediaJobProcessing)
	return err
}

// FailOrphanProcessingPosts помечает как failed посты, которые висят в
// media_status='processing' дольше minAgeSeconds и при этом не имеют активной
// задачи обработки. Такой пост мог остаться, если клиент создал его с
// has_media=true, но так и не отправил файлы (закрыл вкладку/потерял сеть).
func (r *Repository) FailOrphanProcessingPosts(ctx context.Context, minAgeSeconds int) (int64, error) {
	query := `UPDATE posts p
		SET media_status = $1, updated_at = NOW()
		WHERE p.media_status = $2
		  AND p.updated_at < NOW() - ($3 * INTERVAL '1 second')
		  AND NOT EXISTS (
		      SELECT 1 FROM media_jobs j
		      WHERE j.post_id = p.id AND j.status IN ($4, $5)
		  )`
	res, err := r.pool.Exec(ctx, query,
		models.MediaStatusFailed, models.MediaStatusProcessing,
		minAgeSeconds, models.MediaJobQueued, models.MediaJobProcessing)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected(), nil
}
