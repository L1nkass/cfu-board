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
	"os"
	"path"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"cfu-board/internal/models"
	"cfu-board/internal/modules/post/repository"
	userrepo "cfu-board/internal/modules/user/repository"
	"cfu-board/internal/platform/database"
	"cfu-board/internal/platform/media"
	"cfu-board/internal/platform/middleware"
	"cfu-board/internal/platform/storage"
	"cfu-board/internal/platform/worker"
)

const (
	maxSingleFileSize = 25 << 20 // 25 MB — лимит на один загружаемый медиафайл
	maxUploadSize     = 60 << 20 // 60 MB — лимит всего multipart-запроса (форма + медиафайлы)
	maxFormMemory     = 32 << 20 // 32 MB в оперативной памяти, остальное — во временные файлы
	sniffBufferLen    = 512      // сколько байт читаем для определения реального типа файла
)

// mediaSpec описывает допустимый тип медиа: список расширений и функция
// проверки «магических байтов» (реального содержимого) файла.
type mediaSpec struct {
	exts   []string
	label  string // человекочитаемый список форматов для сообщения об ошибке
	verify func(head []byte) bool
}

var (
	imageSpec = mediaSpec{
		exts:  []string{".jpg", ".jpeg", ".png", ".webp"},
		label: "JPG, PNG, WEBP",
		verify: func(h []byte) bool {
			return bytes.HasPrefix(h, []byte{0xFF, 0xD8, 0xFF}) || // JPEG
				bytes.HasPrefix(h, []byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}) || // PNG
				(len(h) >= 12 && bytes.Equal(h[0:4], []byte("RIFF")) && bytes.Equal(h[8:12], []byte("WEBP"))) // WEBP
		},
	}
	videoSpec = mediaSpec{
		exts:  []string{".mp4", ".mov", ".avi"},
		label: "MP4, MOV, AVI",
		verify: func(h []byte) bool {
			isMP4Family := len(h) >= 8 && bytes.Equal(h[4:8], []byte("ftyp")) // MP4 и MOV (QuickTime)
			isAVI := len(h) >= 12 && bytes.Equal(h[0:4], []byte("RIFF")) && bytes.Equal(h[8:12], []byte("AVI "))
			return isMP4Family || isAVI
		},
	}
)

// createPostInput — тело JSON-запроса создания публикации.
type createPostInput struct {
	Title    string `json:"title"`
	Content  string `json:"content"`
	HasMedia bool   `json:"has_media"` // будут ли медиафайлы догружены отдельным запросом
}

// checkPostAuthor проверяет авторизацию и подтверждённый email. Возвращает ID
// автора; при ошибке сам пишет HTTP-ответ и возвращает ok=false.
// Статус верификации берём АКТУАЛЬНЫЙ из БД, а не из JWT: пользователь мог
// верифицироваться уже после получения access-токена.
func checkPostAuthor(w http.ResponseWriter, r *http.Request) (int, bool) {
	authorID, ok := r.Context().Value(middleware.UserIDKey).(int)
	if !ok {
		middleware.RespondWithError(w, http.StatusUnauthorized, "Требуется авторизация")
		return 0, false
	}

	checkCtx, cancel := context.WithTimeout(r.Context(), middleware.DbOpTimeout)
	defer cancel()

	userRepo := userrepo.NewUserRepository(database.GlobalPool)
	author, err := userRepo.GetByID(checkCtx, authorID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			middleware.RespondWithError(w, http.StatusUnauthorized, "Пользователь не найден")
			return 0, false
		}
		slog.Error("не удалось загрузить автора поста из БД", "author_id", authorID, "error", err)
		middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при проверке аккаунта")
		return 0, false
	}
	if !author.IsVerified {
		middleware.RespondWithError(w, http.StatusForbidden, "Публиковать посты могут только пользователи с подтверждённым email")
		return 0, false
	}
	return authorID, true
}

// validatePostFields проверяет текстовые поля публикации. Возвращает текст
// ошибки или пустую строку, если всё в порядке.
func validatePostFields(title, content string) string {
	if title == "" || content == "" {
		return "Заголовок и текст публикации обязательны"
	}
	if utf8.RuneCountInString(title) > 255 {
		return "Заголовок слишком длинный (максимум 255 символов)"
	}
	if utf8.RuneCountInString(content) > 10000 {
		return "Текст публикации слишком длинный (максимум 10000 символов)"
	}
	return ""
}

// CreatePostJSONHandler обрабатывает создание публикации без медиа (POST /posts).
// Отвечает мгновенно: пост сразу попадает в БД. Если клиент передал
// has_media=true, пост создаётся со статусом media_status='processing', а файлы
// догружаются отдельным запросом POST /posts/{id}/media (уже в фоне).
func CreatePostJSONHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1<<20) // JSON — не больше 1 МБ
		var input createPostInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, "Некорректный JSON-запрос")
			return
		}

		title := strings.TrimSpace(input.Title)
		content := strings.TrimSpace(input.Content)
		if msg := validatePostFields(title, content); msg != "" {
			middleware.RespondWithError(w, http.StatusBadRequest, msg)
			return
		}

		authorID, ok := checkPostAuthor(w, r)
		if !ok {
			return
		}

		mediaStatus := models.MediaStatusNone
		if input.HasMedia {
			mediaStatus = models.MediaStatusProcessing
		}

		dbCtx, cancel := context.WithTimeout(r.Context(), middleware.DbOpTimeout)
		defer cancel()
		postID, err := repository.NewRepository(database.GlobalPool).
			CreatePost(dbCtx, authorID, title, content, mediaStatus)
		if err != nil {
			slog.Error("ошибка сохранения поста в БД", "error", err)
			middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сохранения в базу данных")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]any{
			"status":       "success",
			"post_id":      postID,
			"media_status": mediaStatus,
		})
	}
}

// CreatePostMultipartHandler — legacy-совместимый обработчик создания поста с
// медиа одним multipart-запросом (POST /posts/create). Оставлен для старых
// клиентов; новый фронтенд использует POST /posts + POST /posts/{id}/media.
// Файлы пишутся во временные файлы, а сжатие и загрузка в S3 идут в воркере.
func CreatePostMultipartHandler(store storage.Storage, mediaWorker *worker.MediaWorker, mediaTmpDir string) http.HandlerFunc {
	_ = store // медиа сохраняет фоновый воркер через storage.Storage
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, maxUploadSize)

		if err := r.ParseMultipartForm(maxFormMemory); err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, "Не удалось обработать форму. Возможно, превышен лимит размера (максимум 25 МБ на файл)")
			return
		}
		defer func() { _ = r.MultipartForm.RemoveAll() }()

		authorID, ok := checkPostAuthor(w, r)
		if !ok {
			return
		}

		title := strings.TrimSpace(r.FormValue("title"))
		content := strings.TrimSpace(r.FormValue("content"))
		if msg := validatePostFields(title, content); msg != "" {
			middleware.RespondWithError(w, http.StatusBadRequest, msg)
			return
		}

		dir := normalizeMediaTmpDir(mediaTmpDir)

		imageTempPath, imageExt, err := extractTempMediaFile(r, "image", imageSpec, dir)
		if err != nil {
			middleware.RespondWithError(w, http.StatusBadRequest, err.Error())
			return
		}
		videoTempPath, videoExt, err := extractTempMediaFile(r, "video", videoSpec, dir)
		if err != nil {
			removeTempFiles(imageTempPath)
			middleware.RespondWithError(w, http.StatusBadRequest, err.Error())
			return
		}

		mediaStatus := models.MediaStatusNone
		if imageTempPath != "" || videoTempPath != "" {
			mediaStatus = models.MediaStatusProcessing
		}

		dbCtx, cancel := context.WithTimeout(r.Context(), middleware.DbOpTimeout)
		defer cancel()
		postRepo := repository.NewRepository(database.GlobalPool)
		postID, err := postRepo.CreatePost(dbCtx, authorID, title, content, mediaStatus)
		if err != nil {
			slog.Error("ошибка сохранения медиа-поста в БД", "error", err)
			removeTempFiles(imageTempPath, videoTempPath)
			middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сохранения в базу данных")
			return
		}

		if mediaStatus == models.MediaStatusProcessing {
			if _, err := createMediaJobAndEnqueue(dbCtx, postRepo, mediaWorker, postID, authorID,
				imageTempPath, imageExt, videoTempPath, videoExt); err != nil {
				slog.Error("воркер: не удалось поставить задачу обработки медиа", "post_id", postID, "error", err)
				removeTempFiles(imageTempPath, videoTempPath)
				markPostMediaFailed(postRepo, postID)
			}
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]any{
			"status":       "success",
			"message":      "Публикация отправлена на модерацию. Медиафайлы обрабатываются в фоновом режиме и появятся в ленте после одобрения.",
			"post_id":      postID,
			"media_status": mediaStatus,
		})
	}
}

// UploadPostMediaHandler обрабатывает догрузку медиа к уже созданному посту
// (POST /posts/{id}/media). Принимает multipart/form-data с полями image/video,
// стримит файлы сразу в один временный файл (без повторного копирования),
// проверяет расширение и «магические байты», ставит задачу в персистентную
// очередь и сразу отвечает 202 Accepted. Сжатие и загрузка в S3 идут в воркере.
func UploadPostMediaHandler(mediaWorker *worker.MediaWorker, mediaTmpDir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		postID, ok := middleware.ParsePostIDPathValue(r)
		if !ok {
			middleware.RespondWithError(w, http.StatusBadRequest, "Некорректный идентификатор публикации")
			return
		}

		authorID, ok := r.Context().Value(middleware.UserIDKey).(int)
		if !ok {
			middleware.RespondWithError(w, http.StatusUnauthorized, "Требуется авторизация")
			return
		}

		postRepo := repository.NewRepository(database.GlobalPool)
		dbCtx, dbCancel := context.WithTimeout(r.Context(), middleware.DbOpTimeout)
		post, err := postRepo.GetPostByID(dbCtx, postID)
		dbCancel()
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				middleware.RespondWithError(w, http.StatusNotFound, "Публикация не найдена")
				return
			}
			slog.Error("не удалось загрузить пост для загрузки медиа", "post_id", postID, "error", err)
			middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при загрузке публикации")
			return
		}
		if post.AuthorID != authorID {
			middleware.RespondWithError(w, http.StatusForbidden, "Загружать медиа может только автор публикации")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, maxUploadSize)

		dir := normalizeMediaTmpDir(mediaTmpDir)

		imagePath, imageExt, videoPath, videoExt, err := receiveMediaParts(r, dir)
		if err != nil {
			removeTempFiles(imagePath, videoPath)
			markPostMediaFailed(postRepo, postID)
			middleware.RespondWithError(w, http.StatusBadRequest, err.Error())
			return
		}
		if imagePath == "" && videoPath == "" {
			markPostMediaFailed(postRepo, postID)
			middleware.RespondWithError(w, http.StatusBadRequest, "К запросу не приложен медиафайл")
			return
		}

		jobCtx, jobCancel := context.WithTimeout(r.Context(), middleware.DbOpTimeout)
		defer jobCancel()
		jobID, err := createMediaJobAndEnqueue(jobCtx, postRepo, mediaWorker, postID, authorID,
			imagePath, imageExt, videoPath, videoExt)
		if err != nil {
			removeTempFiles(imagePath, videoPath)
			markPostMediaFailed(postRepo, postID)
			slog.Error("воркер: не удалось поставить задачу обработки медиа", "post_id", postID, "error", err)
			middleware.RespondWithError(w, http.StatusInternalServerError, "Не удалось поставить медиа в очередь обработки")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusAccepted)
		json.NewEncoder(w).Encode(map[string]any{
			"status":       "success",
			"post_id":      postID,
			"job_id":       jobID,
			"media_status": models.MediaStatusProcessing,
		})
	}
}

// createMediaJobAndEnqueue создаёт персистентную задачу обработки медиа и
// пытается сразу поставить её в in-memory очередь. Если очередь переполнена,
// задача остаётся в БД в статусе queued — воркер подберёт её опросом.
func createMediaJobAndEnqueue(
	ctx context.Context,
	repo *repository.Repository,
	mediaWorker *worker.MediaWorker,
	postID, authorID int,
	imagePath, imageExt, videoPath, videoExt string,
) (int, error) {
	jobID, err := repo.CreateMediaJob(ctx, models.MediaJob{
		PostID:    postID,
		AuthorID:  authorID,
		ImagePath: imagePath,
		ImageExt:  imageExt,
		VideoPath: videoPath,
		VideoExt:  videoExt,
	})
	if err != nil {
		return 0, err
	}
	if err := repo.SetPostMediaStatus(ctx, postID, models.MediaStatusProcessing); err != nil {
		slog.Warn("не удалось отметить медиа как processing", "post_id", postID, "error", err)
	}
	if mediaWorker != nil {
		if !mediaWorker.Enqueue(jobID) {
			slog.Warn("воркер: очередь переполнена, задача останется в БД", "job_id", jobID, "post_id", postID)
		}
	}
	return jobID, nil
}

// markPostMediaFailed best-effort помечает медиа поста как failed, чтобы UI не
// показывал бесконечную обработку, если загрузка/постановка задачи сорвалась.
func markPostMediaFailed(repo *repository.Repository, postID int) {
	ctx, cancel := context.WithTimeout(context.Background(), middleware.DbOpTimeout)
	defer cancel()
	if err := repo.SetPostMediaStatus(ctx, postID, models.MediaStatusFailed); err != nil {
		slog.Warn("не удалось отметить медиа как failed", "post_id", postID, "error", err)
	}
}

// normalizeMediaTmpDir возвращает каталог для временных файлов медиа.
// Если переданный каталог недоступен для записи — возвращает системный temp.
func normalizeMediaTmpDir(dir string) string {
	dir = strings.TrimSpace(dir)
	if dir == "" {
		return os.TempDir()
	}
	// Проверяем, что можем писать в каталог (создаём его, если нужно).
	if err := os.MkdirAll(dir, 0o750); err == nil {
		if f, err := os.CreateTemp(dir, ".cfu_board_write_test_*"); err == nil {
			f.Close()
			os.Remove(f.Name())
			return dir
		}
	}
	slog.Warn("каталог временных медиа недоступен, используем системный temp", "dir", dir)
	return os.TempDir()
}

// receiveMediaParts стримит multipart-части image/video в отдельные временные
// файлы. Возвращает пути и расширения; отсутствующие части — пустые строки.
func receiveMediaParts(r *http.Request, dir string) (imagePath, imageExt, videoPath, videoExt string, err error) {
	mr, err := r.MultipartReader()
	if err != nil {
		return "", "", "", "", fmt.Errorf("не удалось прочитать форму: %w", err)
	}

	for {
		part, perr := mr.NextPart()
		if errors.Is(perr, io.EOF) {
			break
		}
		if perr != nil {
			return imagePath, imageExt, videoPath, videoExt, fmt.Errorf("ошибка чтения формы: %w", perr)
		}

		var spec mediaSpec
		field := part.FormName()
		switch field {
		case "image":
			if imagePath != "" {
				_ = part.Close()
				return imagePath, imageExt, videoPath, videoExt, fmt.Errorf("поле 'image' передано более одного раза")
			}
			spec = imageSpec
		case "video":
			if videoPath != "" {
				_ = part.Close()
				return imagePath, imageExt, videoPath, videoExt, fmt.Errorf("поле 'video' передано более одного раза")
			}
			spec = videoSpec
		default:
			_ = part.Close()
			continue
		}

		savedPath, savedExt, saveErr := savePartToTemp(part, spec, dir)
		_ = part.Close()
		if saveErr != nil {
			return imagePath, imageExt, videoPath, videoExt, saveErr
		}
		if field == "image" {
			imagePath, imageExt = savedPath, savedExt
		} else {
			videoPath, videoExt = savedPath, savedExt
		}
	}
	return imagePath, imageExt, videoPath, videoExt, nil
}

// savePartToTemp проверяет расширение и «магические байты» части и пишет её во
// временный файл, не загружая целиком в память. Размер ограничен 25 МБ.
func savePartToTemp(part interface {
	io.Reader
	FileName() string
}, spec mediaSpec, dir string) (string, string, error) {
	ext := strings.ToLower(path.Ext(part.FileName()))
	if !slices.Contains(spec.exts, ext) {
		return "", "", fmt.Errorf("для медиафайла разрешены только форматы %s", spec.label)
	}

	tmpFile, err := os.CreateTemp(dir, "media_*"+ext)
	if err != nil {
		return "", "", fmt.Errorf("не удалось создать временный файл: %w", err)
	}
	cleanup := func() {
		_ = tmpFile.Close()
		_ = os.Remove(tmpFile.Name())
	}

	// Читаем начало для проверки реального содержимого.
	head := make([]byte, sniffBufferLen)
	n, rerr := io.ReadFull(part, head)
	if rerr != nil && rerr != io.ErrUnexpectedEOF && rerr != io.EOF {
		cleanup()
		return "", "", fmt.Errorf("не удалось прочитать файл: %w", rerr)
	}
	head = head[:n]
	if !spec.verify(head) {
		cleanup()
		return "", "", fmt.Errorf("содержимое файла не соответствует заявленному расширению %s", ext)
	}

	if _, err := tmpFile.Write(head); err != nil {
		cleanup()
		return "", "", fmt.Errorf("ошибка записи временного файла: %w", err)
	}

	// Копируем остаток с жёстким лимитом (25 МБ + 1 байт — чтобы отличить
	// превышение от ровно допустимого размера).
	written, err := io.Copy(tmpFile, io.LimitReader(part, maxSingleFileSize+1))
	if err != nil {
		cleanup()
		return "", "", fmt.Errorf("ошибка записи временного файла: %w", err)
	}
	if int64(len(head))+written > maxSingleFileSize {
		cleanup()
		return "", "", fmt.Errorf("размер медиафайла не должен превышать 25 МБ")
	}
	if err := tmpFile.Close(); err != nil {
		_ = os.Remove(tmpFile.Name())
		return "", "", fmt.Errorf("ошибка закрытия временного файла: %w", err)
	}
	return tmpFile.Name(), ext, nil
}

// removeTempFiles удаляет временные файлы (пустые пути игнорируются).
func removeTempFiles(paths ...string) {
	for _, p := range paths {
		if p != "" {
			_ = os.Remove(p)
		}
	}
}

// saveMediaFile загружает переданный в форме файл в хранилище, предварительно
// проверив размер (до 25МБ), расширение и реальное содержимое («магические байты»),
// а также выполнив сжатие перед отправкой в S3. Если файл не приложен,
// возвращает пустую строку без ошибки. Ключ объекта: "posts/<authorID>_<timestamp><ext>".
func saveMediaFile(r *http.Request, store storage.Storage, field string, authorID int, spec mediaSpec) (string, error) {
	file, header, err := r.FormFile(field)
	if err != nil {
		// Поле отсутствует — это не ошибка, медиа необязательно.
		if errors.Is(err, http.ErrMissingFile) {
			return "", nil
		}
		return "", fmt.Errorf("не удалось получить файл '%s': %w", field, err)
	}
	defer file.Close()

	if header.Size > maxSingleFileSize {
		return "", fmt.Errorf("размер файла '%s' не должен превышать 25 МБ", field)
	}

	ext := strings.ToLower(path.Ext(header.Filename))
	if !slices.Contains(spec.exts, ext) {
		return "", fmt.Errorf("для поля '%s' разрешены только форматы %s", field, spec.label)
	}

	// Читаем начало файла для проверки реального содержимого.
	head := make([]byte, sniffBufferLen)
	n, err := io.ReadFull(file, head)
	if err != nil && err != io.ErrUnexpectedEOF && err != io.EOF {
		return "", fmt.Errorf("не удалось прочитать файл '%s': %w", field, err)
	}
	head = head[:n]
	if !spec.verify(head) {
		return "", fmt.Errorf("содержимое файла '%s' не соответствует заявленному расширению %s", field, ext)
	}

	// Склеиваем уже прочитанное начало с остатком потока.
	rawReader := io.MultiReader(bytes.NewReader(head), file)

	// Выполняем сжатие изображения или видео перед отправкой в S3.
	var uploadReader io.Reader = rawReader
	uploadSize := header.Size
	uploadExt := ext

	if field == "image" {
		compressedR, cSize, cExt, err := media.CompressImage(rawReader, ext)
		if err != nil {
			slog.Warn("ошибка при сжатии изображения", "error", err)
		} else {
			uploadReader = compressedR
			uploadSize = cSize
			uploadExt = cExt
		}
	} else if field == "video" {
		compressedR, cSize, cExt, err := media.CompressVideo(r.Context(), rawReader, ext)
		if err != nil {
			slog.Warn("ошибка при сжатии видео", "error", err)
		} else {
			uploadReader = compressedR
			uploadSize = cSize
			uploadExt = cExt
		}
	}

	if uploadSize > maxSingleFileSize {
		return "", fmt.Errorf("размер сжатого файла '%s' превышает 25 МБ", field)
	}

	key := fmt.Sprintf("posts/%d_%d%s", authorID, time.Now().UnixNano(), uploadExt)

	// Таймаут — из контекста запроса (для аплоада это UploadTimeout ~15 мин).
	url, err := store.Save(r.Context(), key, uploadReader, uploadSize, middleware.ContentTypeForExt(uploadExt))
	if err != nil {
		return "", fmt.Errorf("не удалось сохранить файл '%s': %w", field, err)
	}
	return url, nil
}

// postFeedLimit ограничивает пагинацию ленты: по умолчанию 20, потолок 100.

const (
	DefaultPostsLimit = 20
	MaxPostsLimit     = 100
)

// ListPostsHandler обрабатывает ленту публикаций (GET /posts?limit=&offset=).
// Публичный эндпоинт: лента видна всем, при валидном токене поле liked_by_me
// персонализируется (OptionalAuthMiddleware). Сортировка — новые сверху
// (created_at DESC, id DESC). Ответ — массив постов; пустая лента — [] а не null.
func ListPostsHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		limit, err := middleware.ParseQueryInt(r, "limit", middleware.DefaultPostsLimit)
		if err != nil || limit < 1 || limit > middleware.MaxPostsLimit {
			middleware.RespondWithError(w, http.StatusBadRequest, "Параметр limit: целое число от 1 до 100")
			return
		}
		offset, err := middleware.ParseQueryInt(r, "offset", 0)
		if err != nil || offset < 0 {
			middleware.RespondWithError(w, http.StatusBadRequest, "Параметр offset: целое неотрицательное число")
			return
		}

		// Для анонимов UserID в контексте нет — ListPostsWithLikes трактует 0
		// как «никого не смотрим», liked_by_me=false.
		viewerID, _ := r.Context().Value(middleware.UserIDKey).(int)

		postRepo := repository.NewRepository(database.GlobalPool)
		dbCtx, cancel := context.WithTimeout(r.Context(), middleware.DbOpTimeout)
		defer cancel()

		posts, err := postRepo.ListPostsWithLikes(dbCtx, viewerID, limit, offset)
		if err != nil {
			slog.Error("не удалось загрузить ленту постов", "error", err)
			middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при загрузке публикаций")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(posts)
	}
}

// DeletePostHandler обрабатывает удаление публикации по её ID (DELETE /posts/{id}).
// Удалить пост может его автор или администратор. ID пользователя берётся из
// JWT-контекста: при совпадении с автором поста удаление разрешается, иначе
// проверяется флаг is_admin пользователя в БД — только админ может удалить
// чужую публикацию. Проверка прав дублируется в SQL (атомарная защита от гонок).
// После удаления записи из хранилища удаляются связанные медиафайлы, чтобы не
// оставлять мусор.
func DeletePostHandler(store storage.Storage) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodDelete {
			middleware.RespondWithError(w, http.StatusMethodNotAllowed, "Метод не поддерживается")
			return
		}

		postID, err := strconv.Atoi(strings.TrimSpace(r.PathValue("id")))
		if err != nil || postID <= 0 {
			middleware.RespondWithError(w, http.StatusBadRequest, "Некорректный идентификатор публикации")
			return
		}

		userID, ok := r.Context().Value(middleware.UserIDKey).(int)
		if !ok {
			middleware.RespondWithError(w, http.StatusUnauthorized, "Требуется авторизация")
			return
		}

		postRepo := repository.NewRepository(database.GlobalPool)
		userRepo := userrepo.NewUserRepository(database.GlobalPool)
		dbCtx, cancel := context.WithTimeout(r.Context(), middleware.DbOpTimeout)
		defer cancel()

		// Сначала грузим пост: чтобы отличить «не существует» (404) от
		// «чужой» (403) и узнать URL медиа для последующей очистки.
		post, err := postRepo.GetPostByID(dbCtx, postID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				middleware.RespondWithError(w, http.StatusNotFound, "Публикация не найдена")
				return
			}
			slog.Error("не удалось загрузить пост для удаления", "post_id", postID, "error", err)
			middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при загрузке публикации")
			return
		}

		// Проверка прав: автор удаляет свою публикацию, иначе — только админ
		// может удалить чужую.
		isAuthor := post.AuthorID == userID
		if !isAuthor {
			actor, err := userRepo.GetByID(dbCtx, userID)
			if err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					middleware.RespondWithError(w, http.StatusNotFound, "Пользователь не найден")
					return
				}
				slog.Error("не удалось загрузить пользователя для проверки прав", "user_id", userID, "error", err)
				middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка сервера при проверке прав доступа")
				return
			}
			if !actor.IsAdmin {
				middleware.RespondWithError(w, http.StatusForbidden, "Удалить публикацию может только её автор или администратор")
				return
			}
		}

		// Если у поста ещё есть незавершённая задача обработки медиа, удаляем
		// её временные файлы до удаления записи (сама задача уйдёт каскадом).
		if job, jerr := postRepo.GetMediaJobByPostID(dbCtx, postID); jerr == nil && job != nil {
			removeTempFiles(job.ImagePath, job.VideoPath)
		}

		// Удаляем запись: для автора — с проверкой авторства в SQL (защита от
		// гонок), для админа — по ID независимо от автора.
		var deleted bool
		if isAuthor {
			deleted, err = postRepo.DeletePostByID(dbCtx, postID, userID)
		} else {
			deleted, err = postRepo.DeletePostByIDAdmin(dbCtx, postID)
		}
		if err != nil {
			slog.Error("не удалось удалить пост из БД", "post_id", postID, "user_id", userID, "error", err)
			middleware.RespondWithError(w, http.StatusInternalServerError, "Ошибка удаления публикации")
			return
		}
		if !deleted {
			// Между чтением и удалением пост мог исчезнуть.
			middleware.RespondWithError(w, http.StatusNotFound, "Публикация не найдена")
			return
		}

		// Подчищаем медиафайлы из хранилища (best-effort: ошибки удаления не
		// критичны, ведь запись в БД уже удалена — осиротевший объект не
		// должен ронять ответ).
		delCtx, delCancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer delCancel()
		for _, u := range []string{post.ImageURL, post.VideoURL} {
			if u == "" {
				continue
			}
			if err := store.Delete(delCtx, u); err != nil {
				slog.Warn("не удалось удалить медиафайл поста", "post_id", postID, "url", u, "error", err)
			}
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]any{
			"status":  "success",
			"message": "Публикация успешно удалена",
		})
	}
}

// extractTempMediaFile читает файл из multipart-формы, проверяет расширение
// и магические байты, сохраняет его во временный файл на диске и возвращает
// путь к этому файлу, расширение и ошибку (если есть). Если поле отсутствует —
// возвращает пустую строку и nil ошибки. Используется для быстрой отдачи
// ответа клиенту, а тяжелое сжатие и загрузка в S3 идут фоновым воркером.
func extractTempMediaFile(r *http.Request, field string, spec mediaSpec, dir string) (string, string, error) {
	file, header, err := r.FormFile(field)
	if err != nil {
		if errors.Is(err, http.ErrMissingFile) {
			return "", "", nil // медиа необязательно
		}
		return "", "", fmt.Errorf("не удалось получить файл '%s': %w", field, err)
	}
	defer file.Close()

	if header.Size > maxSingleFileSize {
		return "", "", fmt.Errorf("размер файла '%s' не должен превышать 25 МБ", field)
	}

	ext := strings.ToLower(path.Ext(header.Filename))
	if !slices.Contains(spec.exts, ext) {
		return "", "", fmt.Errorf("для поля '%s' разрешены только форматы %s", field, spec.label)
	}

	// Читаем начало для проверки магических байтов
	head := make([]byte, sniffBufferLen)
	n, err := io.ReadFull(file, head)
	if err != nil && err != io.ErrUnexpectedEOF && err != io.EOF {
		return "", "", fmt.Errorf("не удалось прочитать файл '%s': %w", field, err)
	}
	head = head[:n]
	if !spec.verify(head) {
		return "", "", fmt.Errorf("содержимое файла '%s' не соответствует заявленному расширению %s", field, ext)
	}

	// Сохраняем во временный файл (перечисляем уже прочитанное начало + остаток)
	tmpFile, err := os.CreateTemp(normalizeMediaTmpDir(dir), "media_*"+ext)
	if err != nil {
		return "", "", fmt.Errorf("не удалось создать временный файл: %w", err)
	}

	// Сначала записываем заголовок
	if _, err := tmpFile.Write(head); err != nil {
		_ = tmpFile.Close()
		_ = os.Remove(tmpFile.Name())
		return "", "", fmt.Errorf("ошибка записи временного файла: %w", err)
	}
	// Потом остаток потока
	if _, err := io.Copy(tmpFile, file); err != nil {
		_ = tmpFile.Close()
		_ = os.Remove(tmpFile.Name())
		return "", "", fmt.Errorf("ошибка записи временного файла: %w", err)
	}
	if err := tmpFile.Close(); err != nil {
		_ = os.Remove(tmpFile.Name())
		return "", "", fmt.Errorf("ошибка закрытия временного файла: %w", err)
	}

	return tmpFile.Name(), ext, nil
}
