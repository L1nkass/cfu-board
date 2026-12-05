"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { ApiError, getAccessToken, refreshAccessToken } from "@/lib/api";
import { qk } from "@/lib/queries";

export type UploadStatus = "uploading" | "done" | "error";

export interface UploadItem {
  id: string;
  postId: number;
  label: string;
  loaded: number;
  total: number;
  status: UploadStatus;
  error?: string;
  files: File[];
}

interface UploadsContextValue {
  uploads: UploadItem[];
  /** Запускает фоновую загрузку медиа для уже созданного поста. */
  start: (postId: number, files: File[]) => void;
  retry: (id: string) => void;
  dismiss: (id: string) => void;
}

const UploadsContext = createContext<UploadsContextValue | null>(null);

/**
 * Загружает медиа через XMLHttpRequest: в отличие от fetch он умеет отдавать
 * прогресс отправки. При 401 один раз продлевает токен и повторяет запрос.
 */
function sendUpload(
  postId: number,
  files: File[],
  onProgress: (loaded: number, total: number) => void,
): Promise<void> {
  const doSend = () =>
    new Promise<void>((resolve, reject) => {
      const fd = new FormData();
      for (const file of files) {
        fd.append(file.type.startsWith("image/") ? "image" : "video", file);
      }

      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/posts/${postId}/media`);
      xhr.timeout = 15 * 60_000; // как HTTP_UPLOAD_TIMEOUT на бэкенде

      const token = getAccessToken();
      if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(e.loaded, e.total);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
          return;
        }
        let message = `Ошибка загрузки (HTTP ${xhr.status})`;
        try {
          const data = JSON.parse(xhr.responseText) as { error?: string };
          if (data?.error) message = data.error;
        } catch {
          /* тело не JSON — оставляем общее сообщение */
        }
        reject(new ApiError(xhr.status, message));
      };
      xhr.onerror = () => reject(new Error("Сеть недоступна — проверьте подключение"));
      xhr.ontimeout = () => reject(new Error("Время загрузки истекло"));
      xhr.send(fd);
    });

  return doSend().catch(async (err) => {
    if (err instanceof ApiError && err.status === 401 && (await refreshAccessToken())) {
      return doSend();
    }
    throw err;
  });
}

/**
 * Глобальный менеджер загрузок медиа. Живёт в Providers (а не на странице
 * создания поста), поэтому загрузка продолжается при переходах по сайту.
 */
export function UploadsProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const patch = useCallback((id: string, next: Partial<UploadItem>) => {
    setUploads((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...next } : item)),
    );
  }, []);

  const invalidate = useCallback(
    (postId: number) => {
      void queryClient.invalidateQueries({ queryKey: qk.feed });
      void queryClient.invalidateQueries({ queryKey: qk.post(postId) });
      void queryClient.invalidateQueries({ queryKey: ["userPosts"] });
      void queryClient.invalidateQueries({ queryKey: qk.pending });
    },
    [queryClient],
  );

  const run = useCallback(
    async (id: string, postId: number, files: File[]) => {
      patch(id, { status: "uploading", loaded: 0, error: undefined });
      try {
        await sendUpload(postId, files, (loaded, total) =>
          patch(id, { loaded, total }),
        );
        patch(id, { status: "done" });
        invalidate(postId);
        toast.success("Медиа загружены — публикация обрабатывается");
        timers.current[id] = setTimeout(() => {
          setUploads((prev) => prev.filter((item) => item.id !== id));
          delete timers.current[id];
        }, 5000);
      } catch (err) {
        patch(id, {
          status: "error",
          error: err instanceof Error ? err.message : "Не удалось загрузить медиа",
        });
        // Бэкенд помечает media_status=failed — обновим карточки.
        invalidate(postId);
        toast.error("Не удалось загрузить медиа");
      }
    },
    [patch, invalidate],
  );

  const start = useCallback(
    (postId: number, files: File[]) => {
      if (files.length === 0) return;
      const id = `${postId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const total = files.reduce((sum, file) => sum + file.size, 0);
      const label = files.map((file) => file.name).join(", ");
      setUploads((prev) => [
        ...prev,
        { id, postId, files, label, loaded: 0, total, status: "uploading" },
      ]);
      void run(id, postId, files);
    },
    [run],
  );

  const retry = useCallback(
    (id: string) => {
      const item = uploads.find((u) => u.id === id);
      if (!item) return;
      void run(id, item.postId, item.files);
    },
    [uploads, run],
  );

  const dismiss = useCallback((id: string) => {
    if (timers.current[id]) {
      clearTimeout(timers.current[id]);
      delete timers.current[id];
    }
    setUploads((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const value = useMemo(
    () => ({ uploads, start, retry, dismiss }),
    [uploads, start, retry, dismiss],
  );

  return (
    <UploadsContext.Provider value={value}>
      {children}
      <UploadsIndicator />
    </UploadsContext.Provider>
  );
}

export function useUploads(): UploadsContextValue {
  const ctx = useContext(UploadsContext);
  if (!ctx) throw new Error("useUploads должен использоваться внутри UploadsProvider");
  return ctx;
}

/** Плавающий виджет прогресса загрузок (не блокирует интерфейс). */
function UploadsIndicator() {
  const { uploads, retry, dismiss } = useUploads();
  if (uploads.length === 0) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
      {uploads.map((item) => {
        const pct =
          item.total > 0
            ? Math.min(100, Math.round((item.loaded / item.total) * 100))
            : 0;
        return (
          <div
            key={item.id}
            className="rounded-xl border border-[#323b4f] bg-card/95 p-3 shadow-lg backdrop-blur"
          >
            <div className="flex items-start gap-2">
              <span className="mt-0.5 shrink-0">
                {item.status === "uploading" && (
                  <Loader2 className="h-4 w-4 animate-spin text-[#ffe066]" />
                )}
                {item.status === "done" && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                )}
                {item.status === "error" && (
                  <AlertCircle className="h-4 w-4 text-destructive" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">
                  {item.status === "uploading"
                    ? `Загрузка медиа — ${pct}%`
                    : item.status === "done"
                      ? "Медиа загружены"
                      : "Ошибка загрузки"}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {item.error ?? item.label}
                </p>
                {item.status === "uploading" && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#323b4f]">
                    <div
                      className="h-full bg-[#ffe066] transition-[width] duration-200"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}
                {item.status === "error" && (
                  <button
                    type="button"
                    onClick={() => retry(item.id)}
                    className="mt-1 text-[11px] font-medium text-[#ffe066] hover:underline"
                  >
                    Повторить
                  </button>
                )}
              </div>
              {item.status !== "uploading" && (
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label="Скрыть"
                  className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
