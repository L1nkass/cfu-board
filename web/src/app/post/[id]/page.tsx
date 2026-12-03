"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { LikeButton } from "@/components/like-button";
import { useAuth } from "@/lib/auth";
import {
  createComment,
  deleteComment,
  deletePost,
  fetchComments,
  fetchPost,
  likeComment,
  qk,
} from "@/lib/queries";
import type { Comment } from "@/lib/types";

function CommentList({
  comments,
  postAuthorId,
  onReply,
}: {
  comments: Comment[];
  postAuthorId: number;
  onReply: (comment: Comment) => void;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useParams<{ id: string }>();
  const postId = Number(params.id);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [mutationError, setMutationError] = useState("");

  const mutateComment = async (commentId: number, action: "delete" | "like") => {
    if (!user) {
      router.push("/login");
      return;
    }
    if (pendingId !== null) return;

    setPendingId(commentId);
    setMutationError("");
    try {
      if (action === "delete") {
        await deleteComment(postId, commentId);
      } else {
        const comment = findComment(comments, commentId);
        if (comment) await likeComment(postId, commentId, !comment.liked_by_me);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: qk.comments(postId) }),
        queryClient.invalidateQueries({ queryKey: qk.post(postId) }),
      ]);
    } catch (error) {
      setMutationError(error instanceof Error ? error.message : "Не удалось изменить комментарий.");
    } finally {
      setPendingId(null);
    }
  };

  const renderComment = (comment: Comment, depth = 0): React.ReactNode => (
    <article className={`comment-item${depth > 0 ? " comment-reply" : ""}`} key={comment.id}>
      <Link className="post-page-author" href={`/user/${comment.author_id}`}>
        {comment.author_name}
      </Link>
      <p>{comment.content}</p>
      <div className="post-page-actions">
        <button
          className="back-link"
          type="button"
          disabled={pendingId === comment.id}
          onClick={() => mutateComment(comment.id, "like")}
        >
          {comment.liked_by_me ? "Убрать лайк" : "Лайк"} · {comment.likes_count}
        </button>
        {depth === 0 && user && (
          <button className="back-link" type="button" onClick={() => onReply(comment)}>
            Ответить
          </button>
        )}
        {(user?.id === comment.author_id || user?.id === postAuthorId) && (
          <button
            className="back-link"
            type="button"
            disabled={pendingId === comment.id}
            onClick={() => mutateComment(comment.id, "delete")}
          >
            {pendingId === comment.id ? "Обработка…" : "Удалить"}
          </button>
        )}
      </div>
      {comment.replies?.map((reply) => renderComment(reply, depth + 1))}
    </article>
  );

  return (
    <>
      {mutationError && <p className="form-error" role="alert">{mutationError}</p>}
      {comments.map((comment) => renderComment(comment))}
    </>
  );
}

function findComment(comments: Comment[], id: number): Comment | undefined {
  for (const comment of comments) {
    if (comment.id === id) return comment;
    const reply = findComment(comment.replies ?? [], id);
    if (reply) return reply;
  }
  return undefined;
}

export default function PostPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const [commentText, setCommentText] = useState("");
  const [commentError, setCommentError] = useState("");
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [replyTo, setReplyTo] = useState<Comment | null>(null);

  const postQuery = useQuery({
    queryKey: qk.post(id),
    queryFn: () => fetchPost(id),
    enabled: Number.isInteger(id) && id > 0,
  });
  const commentsQuery = useQuery({
    queryKey: qk.comments(id),
    queryFn: () => fetchComments(id),
    enabled: Number.isInteger(id) && id > 0,
  });

  const deleteMutation = useMutation({
    mutationFn: () => deletePost(id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: qk.feed }),
        queryClient.invalidateQueries({ queryKey: qk.userPosts(user?.id ?? 0) }),
        queryClient.invalidateQueries({ queryKey: qk.comments(id) }),
        queryClient.removeQueries({ queryKey: qk.post(id) }),
      ]);
      router.replace("/profile");
    },
  });

  const submitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCommentError("");
    if (commentSubmitting) return;
    if (!user) {
      router.push("/login");
      return;
    }

    const content = commentText.trim();
    if (!content) {
      setCommentError("Введите текст комментария.");
      return;
    }
    if (content.length > 2000) {
      setCommentError("Комментарий не может превышать 2000 символов.");
      return;
    }

    setCommentSubmitting(true);
    try {
      await createComment(id, content, replyTo?.id);
      setCommentText("");
      setReplyTo(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: qk.comments(id) }),
        queryClient.invalidateQueries({ queryKey: qk.post(id) }),
      ]);
    } catch (err) {
      setCommentError(err instanceof Error ? err.message : "Не удалось добавить комментарий.");
    } finally {
      setCommentSubmitting(false);
    }
  };

  if (!Number.isInteger(id) || id <= 0) return <main className="simple-page empty">Некорректная ссылка на публикацию.</main>;
  if (postQuery.isLoading || authLoading) return <main className="simple-page loading">Загрузка публикации…</main>;
  if (postQuery.isError || !postQuery.data) return <main className="simple-page empty">Публикация не найдена или недоступна.</main>;

  const post = postQuery.data;
  const canSeeStatus = (post.status === "pending" || post.status === "rejected") &&
    (post.author_id === user?.id || user?.is_admin);

  return (
    <main className="post-page">
      <article className="post-page-card">
        <div className="post-page-media">
          {post.image_url && <img src={post.image_url} alt={post.title} />}
          {post.video_url && <video src={post.video_url} controls />}
          {!post.image_url && !post.video_url && <div className="post-media-fallback">Медиа к публикации не добавлено</div>}
        </div>
        <div className="post-page-info">
          <header className="post-page-header">
            <h1 className="post-page-title">{post.title}</h1>
            {canSeeStatus && (
              <p className={`post-page-status ${post.status}`}>
                {post.status === "pending"
                  ? "На модерации"
                  : `Отклонено${post.rejection_reason ? `: ${post.rejection_reason}` : ""}`}
              </p>
            )}
          </header>
          <p className="post-page-content">{post.content}</p>
          <div className="post-page-meta">
            <Link className="post-page-author" href={`/user/${post.author_id}`}>Автор: {post.author_name}</Link>
            <div className="post-page-actions">
              <LikeButton postId={post.id} likesCount={post.likes_count} liked={post.liked_by_me} viewsCount={post.views_count} />
              <span>{post.views_count} просмотров</span>
              {(user?.id === post.author_id || user?.is_admin) && (
                <button className="back-link" type="button" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate()}>
                  {deleteMutation.isPending ? "Удаляем…" : "Удалить"}
                </button>
              )}
            </div>
          </div>
        </div>
      </article>

      <section className="post-page-card post-page-info">
        <h2 id="comments">Комментарии: {post.comments_count}</h2>
        {commentsQuery.isLoading && <p className="loading">Загружаем комментарии…</p>}
        {commentsQuery.isError && <p className="form-error">Комментарии не загрузились.</p>}
        {commentsQuery.data && (
          <CommentList
            comments={commentsQuery.data}
            postAuthorId={post.author_id}
            onReply={(comment) => {
              setReplyTo(comment);
              setCommentText("");
              setCommentError("");
              document.querySelector<HTMLTextAreaElement>("#comment-text")?.focus();
            }}
          />
        )}
        <form onSubmit={submitComment}>
          {replyTo && (
            <p className="comment-reply-context">
              Ответ {replyTo.author_name}
              <button
                className="back-link"
                type="button"
                onClick={() => setReplyTo(null)}
              >
                Отменить
              </button>
            </p>
          )}
          <label className="field">Комментарий
            <textarea
              id="comment-text"
              value={commentText}
              onChange={(event) => setCommentText(event.target.value)}
              maxLength={2000}
              disabled={commentSubmitting}
            />
          </label>
          {commentError && <p className="form-error" role="alert">{commentError}</p>}
          <button className="form-button" type="submit" disabled={commentSubmitting || !user}>
            {commentSubmitting ? "Отправляем…" : "Отправить"}
          </button>
        </form>
      </section>
    </main>
  );
}
