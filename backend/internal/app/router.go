// Package api — главный роутер CFU-Board.
//
// NewRouter связывает все хендлеры (auth, users, posts, comments, likes,
// health, docs) с путями из docs/openapi.yaml и навешивает глобальные
// middleware (middleware.Recover, middleware.RequestID, middleware.AccessLogger, middleware.SecurityHeaders, CORS,
// Timeout) + точечные Auth/OptionalAuth и RateLimit для auth-эндпоинтов.
package app

import (
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"cfu-board/internal/models"
	authHandler "cfu-board/internal/modules/auth/handler"
	"cfu-board/internal/modules/auth/service"
	commentHandler "cfu-board/internal/modules/comment/handler"
	likeHandler "cfu-board/internal/modules/like/handler"
	postHandler "cfu-board/internal/modules/post/handler"
	userHandler "cfu-board/internal/modules/user/handler"
	"cfu-board/internal/platform/config"
	"cfu-board/internal/platform/middleware"
	"cfu-board/internal/platform/storage"
	"cfu-board/internal/platform/worker"
)

// chain оборачивает h middleware в порядке перечисления:
// chain(h, A, B, C) => A(B(C(h))).
func chain(h http.Handler, middlewares ...func(http.Handler) http.Handler) http.Handler {
	for i := len(middlewares) - 1; i >= 0; i-- {
		h = middlewares[i](h)
	}
	return h
}

// NewRouter собирает http.ServeMux со всеми роутами и возвращает готовый
// http.Handler с глобальными middleware.
//
// Сигнатура зафиксирована вызовом из cmd/app/main.go:
//
//	handler := api.NewRouter(authService, []byte(cfg.JWT.Secret), database.GlobalPool, cfg, store)
func NewRouter(
	authService *service.AuthService,
	jwtSecret []byte,
	pool *pgxpool.Pool,
	cfg *config.Config,
	store storage.Storage,
	mediaWorker *worker.MediaWorker,
) http.Handler {
	mux := http.NewServeMux()

	auth := middleware.AuthMiddleware(jwtSecret)
	optionalAuth := middleware.OptionalAuthMiddleware(jwtSecret)

	// Rate-limiter для auth-эндпоинтов: всплеск 20, восстановление
	// 1 токен/сек. Отдельный инстанс, чтобы лимит логина/регистрации
	// не съедал лимит остальных роутов.
	authLimiter := middleware.NewRateLimiter(20)
	authRateLimit := middleware.RateLimitMiddleware(authLimiter, time.Second)

	// --- Auth: регистрация, вход, токены, подтверждение email ---
	mux.Handle("POST /register", chain(
		authHandler.RegisterHandler(authService),
		authRateLimit,
	))
	mux.Handle("POST /login", chain(
		authHandler.LoginHandler(authService),
		authRateLimit,
	))
	mux.Handle("POST /refresh", chain(
		authHandler.RefreshHandler(authService),
		authRateLimit,
	))
	mux.Handle("POST /logout", authHandler.LogoutHandler(authService))
	mux.Handle("GET /verify", chain(
		authHandler.VerifyHandler(authService),
		authRateLimit,
	))
	mux.Handle("POST /resend-verification", chain(
		authHandler.ResendVerificationHandler(authService),
		authRateLimit,
	))
	mux.Handle("POST /forgot-password", chain(
		authHandler.ForgotPasswordHandler(authService),
		authRateLimit,
	))
	mux.Handle("POST /reset-password", chain(
		authHandler.ResetPasswordHandler(authService),
		authRateLimit,
	))

	// --- Users: профили ---
	// Важно: "GET /users/me" регистрируем раньше/наряду с "GET /users/{id}".
	// ServeMux Go 1.22+ отдаёт предпочтение более специфичному шаблону,
	// поэтому /users/me не будет проглочен wildcard-ом {id}.
	mux.Handle("GET /users/me", chain(
		userHandler.GetMyProfileHandler(),
		auth,
	))
	mux.Handle("PATCH /users/me/avatar", chain(
		userHandler.SetAvatarHandler(store),
		auth,
	))
	mux.Handle("GET /users/me/posts/count", chain(
		userHandler.GetMyRejectedCountHandler(),
		auth,
	))
	mux.Handle("PATCH /users/me/email", chain(
		authHandler.ChangeEmailHandler(authService),
		auth,
	))
	mux.Handle("GET /users/{id}", chain(
		userHandler.GetUserProfileHandler(),
		optionalAuth,
	))
	// Лента автора — тем же шаблоном {id}, но с суффиксом /posts.
	// Конфликта с /users/{id} нет: шаблоны различаются длиной пути.
	mux.Handle("GET /users/{id}/posts", chain(
		userHandler.ListUserPostsHandler(),
		optionalAuth,
	))
	// Агрегированная статистика по публикациям автора (сумма лайков и
	// комментариев). Сначала /users/me и /users/{id}, потом /users/{id}/posts
	// и /users/{id}/stats — шаблоны не пересекаются.
	mux.Handle("GET /users/{id}/stats", chain(
		userHandler.GetUserStatsHandler(),
		optionalAuth,
	))
	// Кто сейчас на сайте — активность за последние onlineWindow.
	mux.Handle("GET /users/online", chain(
		userHandler.GetOnlineUsersHandler(),
	))

	// --- Posts: лента, создание, просмотр, удаление ---
	// Лента публичная, с опциональной персонализацией liked_by_me.
	// Важно: "GET /posts" регистрируем до "GET /posts/{id}" — иначе mux
	// попытается распарсить "posts" как {id} (получим 400 вместо ленты).
	mux.Handle("GET /posts", chain(
		postHandler.ListPostsHandler(),
		optionalAuth,
	))
	// Создание поста без медиа — мгновенный JSON-запрос. Медиа догружается
	// отдельным POST /posts/{id}/media (регистрируется на корневом mux ниже,
	// чтобы идти мимо глобального Timeout).
	mux.Handle("POST /posts", chain(
		postHandler.CreatePostJSONHandler(),
		auth,
	))
	// POST /posts/create регистрируется в КОНЦЕ NewRouter на отдельном
	// корневом mux со своим UploadTimeout (мимо глобального Timeout).
	// Публичный просмотр с опциональной персонализацией liked_by_me.
	mux.Handle("GET /posts/{id}", chain(
		likeHandler.GetPostHandler(),
		optionalAuth,
	))
	mux.Handle("DELETE /posts/{id}", chain(
		postHandler.DeletePostHandler(store),
		auth,
	))

	// --- Admin: модерация публикаций (только для админов) ---
	// Права админа проверяются внутри хендлеров по актуальному статусу из БД,
	// поэтому здесь достаточно обычного auth-middlware.
	mux.Handle("GET /admin/posts/pending", chain(
		postHandler.AdminListPendingHandler(),
		auth,
	))
	mux.Handle("GET /admin/posts/pending/count", chain(
		postHandler.AdminPendingCountHandler(),
		auth,
	))
	mux.Handle("POST /admin/posts/{id}/approve", chain(
		postHandler.AdminModeratePostHandler(models.PostStatusApproved),
		auth,
	))
	mux.Handle("POST /admin/posts/{id}/reject", chain(
		postHandler.AdminModeratePostHandler(models.PostStatusRejected),
		auth,
	))
	// Повторная попытка обработки медиа, дошедшей до статуса failed.
	mux.Handle("POST /admin/media-jobs/{id}/retry", chain(
		postHandler.AdminRetryMediaJobHandler(),
		auth,
	))

	// --- Likes ---
	mux.Handle("POST /posts/{id}/likes", chain(
		likeHandler.LikePostHandler(),
		auth,
	))
	mux.Handle("DELETE /posts/{id}/likes", chain(
		likeHandler.UnlikePostHandler(),
		auth,
	))

	// --- Comments ---
	// Публичный список + защищённое создание на одном пути,
	// различаются только методом. Список с опциональной персонализацией
	// liked_by_me (как у GET /posts/{id}).
	mux.Handle("GET /posts/{id}/comments", chain(
		commentHandler.ListCommentsHandler(),
		optionalAuth,
	))
	mux.Handle("POST /posts/{id}/comments", chain(
		commentHandler.CreateCommentHandler(),
		auth,
	))
	mux.Handle("DELETE /posts/{id}/comments/{commentID}", chain(
		commentHandler.DeleteCommentHandler(),
		auth,
	))
	mux.Handle("POST /posts/{id}/comments/{commentID}/likes", chain(
		commentHandler.LikeCommentHandler(),
		auth,
	))
	mux.Handle("DELETE /posts/{id}/comments/{commentID}/likes", chain(
		commentHandler.UnlikeCommentHandler(),
		auth,
	))

	// --- Health ---
	mux.HandleFunc("GET /healthz", HealthHandler)
	mux.Handle("GET /readyz", ReadinessHandler(pool))

	// --- Docs (Redoc + сырая спека) ---
	mux.HandleFunc("GET /docs", DocsHandler)
	mux.HandleFunc("GET /docs/openapi.yaml", OpenAPIYAMLHandler)

	// --- Глобальные middleware ---
	// Порядок (снаружи внутрь):
	// Recover -> RequestID -> AccessLogger -> SecurityHeaders -> CORS -> Timeout -> mux.
	// Recover первым, чтобы ловить паники всех нижележащих слоёв.
	// Исключение: POST /posts/create (загрузка до 500 МБ) идёт МИМО глобального
	// Timeout со своим щедрым UploadTimeout — иначе медленные видео обрывались
	// бы по общему RequestTimeout=60s.
	requestTimeout := 60 * time.Second
	uploadTimeout := 15 * time.Minute
	allowedOrigins := []string{"*"}
	mediaTmpDir := ""
	if cfg != nil {
		if cfg.HTTP.RequestTimeout > 0 {
			requestTimeout = cfg.HTTP.RequestTimeout
		}
		if cfg.HTTP.UploadTimeout > 0 {
			uploadTimeout = cfg.HTTP.UploadTimeout
		}
		if len(cfg.HTTP.AllowedOrigins) > 0 {
			allowedOrigins = cfg.HTTP.AllowedOrigins
		}
		mediaTmpDir = cfg.MediaTmpDir
	}

	uploadHandler := chain(
		postHandler.CreatePostMultipartHandler(store, mediaWorker, mediaTmpDir),
		middleware.Recover,
		middleware.RequestID,
		middleware.AccessLogger,
		middleware.SecurityHeaders,
		middleware.CORS(allowedOrigins),
		middleware.Timeout(uploadTimeout),
		auth,
		middleware.OnlineTrackingMiddleware(jwtSecret, pool),
	)
	// Догрузка медиа к уже созданному посту: тоже долгий запрос, поэтому идёт
	// мимо глобального RequestTimeout со своим UploadTimeout.
	mediaUploadHandler := chain(
		postHandler.UploadPostMediaHandler(mediaWorker, mediaTmpDir),
		middleware.Recover,
		middleware.RequestID,
		middleware.AccessLogger,
		middleware.SecurityHeaders,
		middleware.CORS(allowedOrigins),
		middleware.Timeout(uploadTimeout),
		auth,
		middleware.OnlineTrackingMiddleware(jwtSecret, pool),
	)
	//mux.Handle("POST /posts/create", uploadHandler) — регистрируется ниже
	// на ОТДЕЛЬНОМ mux без глобального Timeout (см. конец функции).

	global := chain(
		mux,
		middleware.Recover,
		middleware.RequestID,
		middleware.AccessLogger,
		middleware.SecurityHeaders,
		middleware.CORS(allowedOrigins),
		middleware.Timeout(requestTimeout),
		middleware.OnlineTrackingMiddleware(jwtSecret, pool),
	)

	// Корневой mux: аплоад — своим хендлером, всё остальное — глобальной цепочкой.
	// Точное совпадение "POST /posts/create" проверяется первым, иначе запрос
	// ушёл бы в global и был бы прибит RequestTimeout.
	root := http.NewServeMux()
	root.Handle("POST /posts/create", uploadHandler)
	root.Handle("POST /posts/{id}/media", mediaUploadHandler)
	root.Handle("/", global)
	return root
}
