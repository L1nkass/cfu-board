"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { apiUpload } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { SuccessResponse } from "@/lib/types";

export default function NewPostPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    else if (!user.is_verified) router.replace("/profile");
  }, [loading, user, router]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError("");
    setSuccess("");

    if (!title.trim()) { setError("Заголовок обязателен."); return; }
    if (!content.trim()) { setError("Текст публикации обязателен."); return; }
    if (title.length > 255) { setError("Заголовок не должен превышать 255 символов."); return; }
    if (content.length > 10000) { setError("Текст не должен превышать 10000 символов."); return; }
    if (image && !["image/jpeg", "image/png", "image/webp"].includes(image.type)) {
      setError("Изображение должно быть JPEG, PNG или WEBP."); return;
    }
    if (video && !["video/mp4", "video/quicktime", "video/x-msvideo"].includes(video.type)) {
      setError("Видео должно быть MP4, MOV или AVI."); return;
    }

    setSubmitting(true);
    const form = new FormData();
    form.append("title", title.trim());
    form.append("content", content);
    if (image) form.append("image", image);
    if (video) form.append("video", video);

    try {
      await apiUpload<SuccessResponse>("/posts/create", form);
      setSuccess("Публикация отправлена на модерацию.");
      router.replace("/profile");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось создать публикацию.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <main className="simple-page loading">Проверяем авторизацию…</main>;
  if (!user) return <main className="simple-page loading">Перенаправление ко входу…</main>;
  if (!user.is_verified) return <main className="simple-page loading">Перенаправление в профиль…</main>;

  return (
    <main className="simple-page">
      <h1>Новая публикация</h1>
      <form onSubmit={submit}>
        <label className="field">Заголовок
          <input name="title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={255} required />
        </label>
        <label className="field">Текст
          <textarea name="content" value={content} onChange={(event) => setContent(event.target.value)} maxLength={10000} required />
        </label>
        <label className="field">Изображение JPEG, PNG или WEBP
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setImage(event.target.files?.[0] ?? null)} />
        </label>
        <label className="field">Видео MP4, MOV или AVI
          <input type="file" accept="video/mp4,video/quicktime,video/x-msvideo" onChange={(event) => setVideo(event.target.files?.[0] ?? null)} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        {success && <p className="form-success" role="status">{success}</p>}
        <button className="form-button" type="submit" disabled={submitting}>
          {submitting ? "Отправляем…" : "Отправить на модерацию"}
        </button>
      </form>
      <p><a className="back-link" href="/profile">Назад в профиль</a></p>
    </main>
  );
}
