package models

import "time"

// Статусы фоновой задачи обработки медиа.
//   - Queued     — задача ждёт обработки воркером;
//   - Processing — воркер сейчас сжимает/загружает файлы;
//   - Done       — обработка завершена успешно;
//   - Failed     — обработка не удалась после всех попыток.
const (
	MediaJobQueued     = "queued"
	MediaJobProcessing = "processing"
	MediaJobDone       = "done"
	MediaJobFailed     = "failed"
)

// MediaJob — персистентная задача обработки медиа публикации. Хранится в БД,
// поэтому переживает рестарт сервера и переполнение in-memory очереди воркера.
// Пути (ImagePath/VideoPath) указывают на временные файлы, созданные при
// загрузке через POST /posts/{id}/media.
type MediaJob struct {
	ID        int
	PostID    int
	AuthorID  int
	ImagePath string
	ImageExt  string
	VideoPath string
	VideoExt  string
	Status    string
	Attempts  int
	LastError string
	CreatedAt time.Time
	UpdatedAt time.Time
}

// HasFiles — true, если в задаче ещё есть необработанные файлы.
func (j *MediaJob) HasFiles() bool { return j.ImagePath != "" || j.VideoPath != "" }
