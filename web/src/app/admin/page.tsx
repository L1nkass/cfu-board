"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { fetchPending, moderate, qk } from "@/lib/queries";

export default function AdminPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<Record<number, string>>({});
  const [notice, setNotice] = useState("");
  const [mutationError, setMutationError] = useState("");
  const [activePostId, setActivePostId] = useState<number | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    else if (!user.is_admin) router.replace("/");
  }, [loading, user, router]);

  const pending = useQuery({ queryKey: qk.pending, queryFn: fetchPending, enabled: !!user?.is_admin });
  const moderation = useMutation({
    mutationFn: ({ id, action }: { id: number; action: "approve" | "reject" }) =>
      moderate(id, action, action === "reject" ? reason[id]?.trim() : undefined),
    onMutate: ({ id }) => {
      setActivePostId(id);
      setNotice("");
      setMutationError("");
    },
    onSuccess: async (result, variables) => {
      setNotice(result.action === "approved" ? "Публикация одобрена." : "Публикация отклонена.");
      setReason((current) => ({ ...current, [variables.id]: "" }));
      setActivePostId(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: qk.pending }),
        queryClient.invalidateQueries({ queryKey: qk.feed }),
        queryClient.invalidateQueries({ queryKey: ["post"] }),
        queryClient.invalidateQueries({ queryKey: ["userPosts"] }),
      ]);
    },
    onSettled: () => setActivePostId(null),
    onError: (error) => setMutationError(error instanceof Error ? error.message : "Не удалось изменить статус публикации."),
  });

  if (loading) return <main className="simple-page loading">Загрузка…</main>;
  if (!user) return <main className="simple-page loading">Перенаправление ко входу…</main>;
  if (!user.is_admin) return <main className="simple-page loading">Перенаправление на главную…</main>;
  if (pending.isLoading) return <main className="simple-page loading">Загружаем очередь…</main>;
  if (pending.isError) return <main className="simple-page empty">Не удалось загрузить очередь модерации.</main>;

  return (
    <main className="admin-page">
      <h1 className="admin-title">Модерация публикаций</h1>
      {notice && <p className="form-success" role="status">{notice}</p>}
      {mutationError && <p className="form-error" role="alert">{mutationError}</p>}
      {pending.data?.length ? pending.data.map((post) => (
        <article className="admin-post" key={post.id}>
          {post.image_url ? <img className="admin-post-media" src={post.image_url} alt={post.title} /> :
            post.video_url ? <video className="admin-post-media" src={post.video_url} controls /> : null}
          <div className="admin-post-content">
            <h2>{post.title}</h2>
            <p>{post.content}</p>
            <label className="field admin-reason">Причина отклонения
              <textarea value={reason[post.id] ?? ""} maxLength={1000} onChange={(event) => setReason((current) => ({ ...current, [post.id]: event.target.value }))} />
            </label>
            <div className="admin-actions">
              <button className="admin-approve" type="button" disabled={activePostId === post.id} onClick={() => moderation.mutate({ id: post.id, action: "approve" })}>{activePostId === post.id ? "Обработка…" : "Одобрить"}</button>
              <button className="admin-reject" type="button" disabled={activePostId === post.id} onClick={() => moderation.mutate({ id: post.id, action: "reject" })}>Отклонить</button>
            </div>
          </div>
        </article>
      )) : <p className="empty">Очередь пуста.</p>}
    </main>
  );
}
