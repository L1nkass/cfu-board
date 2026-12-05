"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Loader2, MessageSquare, Trash2, X } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogClose } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuth } from "@/lib/auth";
import { formatCompact } from "@/lib/format";
import { formatDate, timeAgo } from "@/lib/format";
import { deletePost, fetchPost, qk } from "@/lib/queries";
import { LikeButton } from "@/components/like-button";
import { ViewsCount } from "@/components/views-count";
import { StatusBadge } from "@/components/status-badge";
import type { Post } from "@/lib/types";

interface PostModalProps {
  postId: number;
  open: boolean;
  onClose: () => void;
}

/**
 * Всплывающее окно с полной публикацией. Открывается вместо перехода на
 * отдельную страницу /post/:id, чтобы лента постов оставалась на фоне.
 * Стиль единый с карточкой поста: bg-card, border-post-stroke, rounded-[20px].
 */
export function PostModal({ postId, open, onClose }: PostModalProps) {
  const { data: post, isLoading, isError } = useQuery({
    queryKey: qk.post(postId),
    queryFn: () => fetchPost(postId),
    enabled: open && Number.isFinite(postId),
  });

  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [views, setViews] = useState<number | null>(null);

  useEffect(() => {
    if (post) setViews(post.views_count);
  }, [post?.id, post?.views_count]);

  const remove = useMutation({
    mutationFn: () => deletePost(postId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.feed });
      void queryClient.invalidateQueries({ queryKey: qk.post(postId) });
      onClose();
      toast.success("Публикация удалена");
    },
    onError: (e) => toast.error(e.message),
  });

  if (!open) return null;

  if (isLoading) {
    return (
      <Dialog open={open} onOpenChange={onClose}>
        <DialogContent className="p-8 bg-background text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto mb-4 text-[#ffe066]" />
          <p className="text-muted-foreground">Загрузка публикации…</p>
        </DialogContent>
      </Dialog>
    );
  }

  if (isError || !post) {
    return (
      <Dialog open={open} onOpenChange={onClose}>
        <DialogContent className="p-8 bg-background text-center">
          <p className="text-lg text-muted-foreground mb-4">
            Публикация не найдена или скрыта.
          </p>
          <Button
            onClick={onClose}
            className="bg-[#ffe066] text-[#141722] hover:bg-[#ffd43b]"
          >
            Закрыть
          </Button>
        </DialogContent>
      </Dialog>
    );
  }

  const isAuthor = user?.id === post.author_id;
  const showStatus = post.status !== "approved" && (isAuthor || user?.is_admin);

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent
        className={[
          "bg-card border border-post-stroke shadow-[0_22px_27px_rgba(0,0,0,0.5)]",
          "rounded-[20px] p-0 max-w-[700px] sm:max-w-[700px]",
        ].join(" ")}
      >
        {/* Медиа (верхняя часть). */}
        <div className="relative">
          {post.media_status === "processing" ? (
            <div className="flex h-64 w-full flex-col items-center justify-center gap-2 bg-[#1d222d]">
              <Loader2 className="h-6 w-6 animate-spin text-[#ffe066]" />
              <span className="text-sm text-muted-foreground">
                Медиа загружается…
              </span>
            </div>
          ) : post.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={post.image_url}
              alt={post.title}
              className="h-64 w-full object-cover"
            />
          ) : post.video_url ? (
            <video
              src={post.video_url}
              controls
              className="h-64 w-full"
            />
          ) : post.media_status === "failed" ? (
            <div className="flex h-64 w-full flex-col items-center justify-center gap-2 bg-[#1d222d]">
              <AlertCircle className="h-5 w-5 text-destructive" />
              <span className="text-sm text-muted-foreground">
                Не удалось загрузить медиа
              </span>
            </div>
          ) : (
            <div className="h-64 w-full bg-[#1d222d]" />
          )}
        </div>

        <div className="p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-bold text-post-text">{post.title}</h2>
            {showStatus && <StatusBadge status={post.status} />}
          </div>

          {showStatus && post.status === "pending" && (
            <Alert>
              <AlertDescription>
                Публикация на модерации — она появится в ленте после одобрения.
              </AlertDescription>
            </Alert>
          )}
          {showStatus && post.status === "rejected" && (
            <Alert variant="destructive">
              <AlertDescription>
                Публикация отклонена модератором.
                {post.rejection_reason && <> Причина: {post.rejection_reason}</>}
              </AlertDescription>
            </Alert>
          )}

          <p className="whitespace-pre-wrap text-foreground/90 text-post-text">
            {post.content}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-post-stroke/50 pt-4">
            <div className="flex items-center gap-3">
              <Link
                href={`/user/${post.author_id}`}
                aria-label={`Профиль ${post.author_name}`}
                className="block shrink-0 rounded-full transition-transform hover:scale-105"
                onClick={(e) => e.stopPropagation()}
              >
                <Avatar className="h-10 w-10 border-2 border-[#272e3e]">
                  <AvatarImage src={post.author_avatar || undefined} alt={post.author_name} />
                  <AvatarFallback className="bg-[#272e3e] text-sm">
                    {post.author_name.slice(0, 1).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
              </Link>
              <div className="flex flex-col">
                <Link
                  href={`/user/${post.author_id}`}
                  className="font-medium transition-colors hover:text-[#ffe066] hover:underline"
                  onClick={(e) => e.stopPropagation()}
                >
                  {post.author_name}
                </Link>
                <span className="text-xs text-muted-foreground" title={formatDate(post.created_at)}>
                  {timeAgo(post.created_at)}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <ViewsCount count={views ?? post.views_count} className="text-base" />
              <button
                type="button"
                onClick={(e) => e.stopPropagation()}
                className="flex items-center gap-1.5 rounded-full px-2 py-1 text-base text-muted-foreground transition-colors hover:text-[#ffe066] bg-transparent border-none"
                aria-label={`Комментарии (${post.comments_count})`}
              >
                <MessageSquare className="h-4 w-4" />
                <span className="tabular-nums">{formatCompact(post.comments_count)}</span>
              </button>
              <LikeButton
                postId={post.id}
                likesCount={post.likes_count}
                liked={post.liked_by_me}
                className="text-base"
                onDone={(_likes, _liked, viewsCount) => setViews(viewsCount)}
              />
              {isAuthor && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate()}
                  className="border border-destructive/40 text-destructive hover:bg-destructive/10"
                >
                  {remove.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  Удалить
                </Button>
              )}
            </div>
          </div>
        </div>

        <DialogClose asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100"
            onClick={onClose}
            aria-label="Закрыть"
          >
            <X />
            <span className="sr-only">Закрыть</span>
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
