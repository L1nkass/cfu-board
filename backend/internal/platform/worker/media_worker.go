package worker

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"cfu-board/internal/models"
	"cfu-board/internal/modules/post/repository"
	"cfu-board/internal/platform/media"
	"cfu-board/internal/platform/middleware"
	"cfu-board/internal/platform/storage"
)

const (
	// maxMediaAttempts — сколько раз задача перезапускается после ошибки.
	maxMediaAttempts = 3
	// mediaPollInterval — как часто воркер добирает задачи, оставшиеся в БД
	// (например, если in-memory очередь была переполнена или сервер упал).
	mediaPollInterval = 30 * time.Second
	// mediaTaskQueueSize — размер in-memory очереди задач.
	mediaTaskQueueSize = 100
	// mediaTaskTimeout — предельное время обработки одной задачи.
	mediaTaskTimeout = 10 * time.Minute
	// orphanProcessingAge — через сколько секунд пост в processing без активной
	// задачи считаем «потерянным» и помечаем failed.
	orphanProcessingAge = 30 * 60
)

// MediaWorker управляет пулом фоновых горутин, которые сжимают медиафайлы и
// загружают их в S3/MinIO. Очередь задач хранится в БД (media_jobs), поэтому
// задачи не теряются при переполнении канала или рестарте сервера.
type MediaWorker struct {
	pool        *pgxpool.Pool
	store       storage.Storage
	tasks       chan int
	concurrency int
	wg          sync.WaitGroup
	ctx         context.Context
	cancel      context.CancelFunc
	inflight    sync.Map // jobID -> struct{} — защита от повторной постановки
	mu          sync.RWMutex
	closed      bool
}

// NewMediaWorker создаёт новый экземпляр воркера с указанным числом
// параллельных обработчиков.
func NewMediaWorker(pool *pgxpool.Pool, store storage.Storage, concurrency int) *MediaWorker {
	if concurrency <= 0 {
		concurrency = 2
	}
	ctx, cancel := context.WithCancel(context.Background())
	return &MediaWorker{
		pool:        pool,
		store:       store,
		tasks:       make(chan int, mediaTaskQueueSize),
		concurrency: concurrency,
		ctx:         ctx,
		cancel:      cancel,
	}
}

// Start запускает горутины-обработчики. Перед этим восстанавливает задачи,
// которые остались в БД (в том числе «зависшие» в processing после падения).
func (w *MediaWorker) Start() {
	w.recoverStaleJobs()

	for i := 0; i < w.concurrency; i++ {
		w.wg.Add(1)
		go w.processLoop(i + 1)
	}
	w.wg.Add(1)
	go w.pollLoop()

	slog.Info("фоновый воркер обработки медиа запущен", "workers", w.concurrency)
}

// Enqueue добавляет задачу в очередь по её ID. Возвращает false, если очередь
// переполнена или воркер остановлен. В этом случае задача остаётся в БД в
// статусе queued и будет подобрана периодическим опросом — ничего не теряется.
func (w *MediaWorker) Enqueue(jobID int) bool {
	if jobID <= 0 {
		return false
	}
	// Уже в очереди/в работе — повторно не ставим.
	if _, loaded := w.inflight.LoadOrStore(jobID, struct{}{}); loaded {
		return true
	}

	w.mu.RLock()
	defer w.mu.RUnlock()
	if w.closed {
		w.inflight.Delete(jobID)
		return false
	}

	select {
	case w.tasks <- jobID:
		return true
	default:
		w.inflight.Delete(jobID)
		return false
	}
}

// Stop корректно останавливает воркер, дожидаясь завершения текущих задач.
func (w *MediaWorker) Stop() {
	w.mu.Lock()
	if !w.closed {
		w.closed = true
		w.cancel()
		close(w.tasks)
	}
	w.mu.Unlock()

	w.wg.Wait()
	slog.Info("фоновый воркер обработки медиа остановлен")
}

// recoverStaleJobs возвращает «зависшие» задачи в очередь и ставит в работу всё,
// что осталось в БД после рестарта.
func (w *MediaWorker) recoverStaleJobs() {
	if w.pool == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	repo := repository.NewRepository(w.pool)
	if err := repo.RequeueStuckMediaJobs(ctx); err != nil {
		slog.Error("воркер: не удалось вернуть зависшие задачи в очередь", "error", err)
	}
	ids, err := repo.ListQueuedMediaJobIDs(ctx, mediaTaskQueueSize)
	if err != nil {
		slog.Error("воркер: не удалось загрузить очередь задач", "error", err)
		return
	}
	queued := 0
	for _, id := range ids {
		if w.Enqueue(id) {
			queued++
		}
	}
	slog.Info("воркер: восстановление очереди завершено", "queued", queued)
}

// pollLoop периодически добирает задачи, которые остались в БД в статусе queued.
func (w *MediaWorker) pollLoop() {
	defer w.wg.Done()

	ticker := time.NewTicker(mediaPollInterval)
	defer ticker.Stop()

	for {
		select {
		case <-w.ctx.Done():
			return
		case <-ticker.C:
			w.dispatchQueued()
		}
	}
}

func (w *MediaWorker) dispatchQueued() {
	if w.pool == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	ids, err := repository.NewRepository(w.pool).ListQueuedMediaJobIDs(ctx, mediaTaskQueueSize)
	if err != nil {
		slog.Error("воркер: не удалось прочитать очередь задач", "error", err)
		return
	}
	for _, id := range ids {
		w.Enqueue(id)
	}

	// Страховка: пост мог остаться в processing, если клиент не дослал файлы.
	if failed, ferr := repository.NewRepository(w.pool).
		FailOrphanProcessingPosts(ctx, orphanProcessingAge); ferr != nil {
		slog.Warn("воркер: не удалось отметить потерянные медиа как failed", "error", ferr)
	} else if failed > 0 {
		slog.Info("воркер: помечено потерянных медиа", "count", failed)
	}
}

func (w *MediaWorker) processLoop(workerID int) {
	defer w.wg.Done()

	for jobID := range w.tasks {
		w.handleTask(jobID, workerID)
		w.inflight.Delete(jobID)
	}
}

func (w *MediaWorker) handleTask(jobID, workerID int) {
	dbCtx, dbCancel := context.WithTimeout(context.Background(), 10*time.Second)
	job, err := repository.NewRepository(w.pool).GetMediaJob(dbCtx, jobID)
	dbCancel()
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			// Пост удалили вместе с задачей — работать не с чем.
			slog.Info("воркер: задача исчезла (пост удалён?)", "job_id", jobID)
			return
		}
		slog.Error("воркер: не удалось загрузить задачу", "job_id", jobID, "error", err)
		return
	}

	repo := repository.NewRepository(w.pool)
	attempts := job.Attempts
	slog.Info("воркер: начало обработки медиа",
		"worker_id", workerID, "job_id", jobID, "post_id", job.PostID, "attempt", attempts+1)

	statusCtx, statusCancel := context.WithTimeout(context.Background(), 10*time.Second)
	if err := repo.UpdateMediaJobStatus(statusCtx, jobID, models.MediaJobProcessing, attempts, ""); err != nil {
		slog.Warn("воркер: не удалось отметить задачу как processing", "job_id", jobID, "error", err)
	}
	statusCancel()

	taskCtx, taskCancel := context.WithTimeout(context.Background(), mediaTaskTimeout)
	defer taskCancel()

	var imageURL, videoURL string
	var firstErr error

	// 1. Изображение.
	if job.ImagePath != "" {
		url, err := w.processImage(taskCtx, job)
		if err != nil {
			firstErr = err
			slog.Warn("воркер: ошибка обработки изображения", "job_id", jobID, "post_id", job.PostID, "error", err)
		} else {
			imageURL = url
			// Файл обработан — на повторной попытке его уже не трогаем.
			job.ImagePath, job.ImageExt = "", ""
			w.saveJobFiles(repo, jobID, job)
		}
	}

	// 2. Видео (если картинка не упала — иначе сначала повторяем задачу целиком).
	if firstErr == nil && job.VideoPath != "" {
		url, err := w.processVideo(taskCtx, job)
		if err != nil {
			firstErr = err
			slog.Warn("воркер: ошибка обработки видео", "job_id", jobID, "post_id", job.PostID, "error", err)
		} else {
			videoURL = url
			job.VideoPath, job.VideoExt = "", ""
			w.saveJobFiles(repo, jobID, job)
		}
	}

	resultCtx, resultCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer resultCancel()

	// 3. Успех.
	if firstErr == nil {
		if err := repo.UpdatePostMedia(resultCtx, job.PostID, imageURL, videoURL, models.MediaStatusReady); err != nil {
			slog.Error("воркер: не удалось обновить медиа публикации", "post_id", job.PostID, "error", err)
		}
		_ = repo.UpdateMediaJobStatus(resultCtx, jobID, models.MediaJobDone, attempts, "")
		removeMediaFiles(job.ImagePath, job.VideoPath)
		slog.Info("воркер: медиа успешно обработаны и опубликованы",
			"job_id", jobID, "post_id", job.PostID,
			"image_url", imageURL, "video_url", videoURL)
		return
	}

	// 4. Ошибка: сохраняем частичный результат и решаем, повторять ли задачу.
	attempts++
	errMsg := firstErr.Error()
	if attempts >= maxMediaAttempts {
		if err := repo.UpdatePostMedia(resultCtx, job.PostID, imageURL, videoURL, models.MediaStatusFailed); err != nil {
			slog.Error("воркер: не удалось отметить медиа как failed", "post_id", job.PostID, "error", err)
		}
		_ = repo.UpdateMediaJobStatus(resultCtx, jobID, models.MediaJobFailed, attempts, errMsg)
		removeMediaFiles(job.ImagePath, job.VideoPath)
		slog.Error("воркер: обработка медиа окончательно не удалась",
			"job_id", jobID, "post_id", job.PostID, "attempts", attempts, "error", errMsg)
		return
	}

	// Оставляем задачу в queued — периодический опрос подберёт её снова.
	// Частично загруженные файлы (например, картинка) сохраняются в посте.
	if err := repo.UpdatePostMedia(resultCtx, job.PostID, imageURL, videoURL, models.MediaStatusProcessing); err != nil {
		slog.Error("воркер: не удалось сохранить частичный результат медиа", "post_id", job.PostID, "error", err)
	}
	_ = repo.UpdateMediaJobStatus(resultCtx, jobID, models.MediaJobQueued, attempts, errMsg)
	slog.Warn("воркер: задача будет повторена",
		"job_id", jobID, "post_id", job.PostID, "attempt", attempts, "error", errMsg)
}

// saveJobFiles сохраняет оставшиеся файлы задачи (после успешной обработки
// части). Ошибка не критична: в худшем случае файл обработается повторно.
func (w *MediaWorker) saveJobFiles(repo *repository.Repository, jobID int, job *models.MediaJob) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := repo.UpdateMediaJobFiles(ctx, jobID, job.ImagePath, job.ImageExt, job.VideoPath, job.VideoExt); err != nil {
		slog.Warn("воркер: не удалось обновить файлы задачи", "job_id", jobID, "error", err)
	}
}

func (w *MediaWorker) processImage(ctx context.Context, job *models.MediaJob) (string, error) {
	f, err := os.Open(job.ImagePath)
	if err != nil {
		return "", fmt.Errorf("не удалось открыть изображение: %w", err)
	}
	defer f.Close()

	stat, err := f.Stat()
	if err != nil {
		return "", fmt.Errorf("не удалось прочитать размер изображения: %w", err)
	}
	rawSize := stat.Size()

	compressedR, compSize, outExt, err := media.CompressImage(f, job.ImageExt)
	if err != nil {
		return "", fmt.Errorf("ошибка сжатия изображения: %w", err)
	}

	key := fmt.Sprintf("posts/%d_%d%s", job.AuthorID, time.Now().UnixNano(), outExt)
	url, err := w.store.Save(ctx, key, compressedR, compSize, middleware.ContentTypeForExt(outExt))
	if err != nil {
		return "", fmt.Errorf("ошибка сохранения изображения: %w", err)
	}
	slog.Info("воркер: изображение сжато и загружено в S3",
		"post_id", job.PostID, "raw_size", rawSize, "compressed_size", compSize, "url", url)
	return url, nil
}

func (w *MediaWorker) processVideo(ctx context.Context, job *models.MediaJob) (string, error) {
	f, err := os.Open(job.VideoPath)
	if err != nil {
		return "", fmt.Errorf("не удалось открыть видео: %w", err)
	}
	defer f.Close()

	stat, err := f.Stat()
	if err != nil {
		return "", fmt.Errorf("не удалось прочитать размер видео: %w", err)
	}
	rawSize := stat.Size()

	compressedR, compSize, outExt, err := media.CompressVideo(ctx, f, job.VideoExt)
	if err != nil {
		return "", fmt.Errorf("ошибка сжатия видео: %w", err)
	}

	key := fmt.Sprintf("posts/%d_%d%s", job.AuthorID, time.Now().UnixNano(), outExt)
	url, err := w.store.Save(ctx, key, compressedR, compSize, middleware.ContentTypeForExt(outExt))
	if err != nil {
		return "", fmt.Errorf("ошибка сохранения видео: %w", err)
	}
	slog.Info("воркер: видео сжато и загружено в S3",
		"post_id", job.PostID, "raw_size", rawSize, "compressed_size", compSize, "url", url)
	return url, nil
}

// removeMediaFiles удаляет временные файлы (пустые пути игнорируются).
func removeMediaFiles(paths ...string) {
	for _, p := range paths {
		if p != "" {
			_ = os.Remove(p)
		}
	}
}
