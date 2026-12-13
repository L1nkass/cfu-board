"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Loader2, MessageSquare, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { CommentSection } from "@/components/comment-section";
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
  const router = useRouter();
  const queryClient = useQueryClient();
  const [views, setViews] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const didAutoOpenRef = useRef(false);

  useEffect(() => {
    if (post) setViews(post.views_count);
  }, [post?.id, post?.views_count]);

  // Автовыезд плашки комментариев при открытии поста с комментариями;
  // без комментариев плашка открывается только кнопкой.
  useEffect(() => {
    if (!open) {
      didAutoOpenRef.current = false;
      setDrawerOpen(false);
      return;
    }
    if (!post || didAutoOpenRef.current) return;

    if (post.comments_count > 0) {
      const timer = window.setTimeout(() => {
        didAutoOpenRef.current = true;
        setDrawerOpen(true);
      }, 100);
      return () => window.clearTimeout(timer);
    }

    didAutoOpenRef.current = true;
  }, [open, post]);

  const remove = useMutation({
    mutationFn: () => deletePost(postId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.feed });
      void queryClient.invalidateQueries({ queryKey: qk.post(postId) });
      void queryClient.invalidateQueries({ queryKey: qk.rejectedCount });
      if (post) {
        void queryClient.invalidateQueries({ queryKey: qk.userPosts(post.author_id) });
      }
      onClose();
      toast.success("Публикация удалена");
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  if (!open) return null;

  if (isLoading) {
    return (
      <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) setDrawerOpen(false);
        onClose();
      }}
    >
        <DialogContent className="p-8 bg-background text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto mb-4 text-white" />
          <p className="text-muted-foreground">Загрузка публикации…</p>
        </DialogContent>
      </Dialog>
    );
  }

  if (isError || !post) {
    return (
      <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) setDrawerOpen(false);
        onClose();
      }}
    >
        <DialogContent className="p-8 bg-background text-center">
          <p className="text-lg text-muted-foreground mb-4">
            Публикация не найдена или скрыта.
          </p>
          <Button
            onClick={onClose}
            className="bg-white text-[#141722] hover:bg-[#f1f1f1]"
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
    <>
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) setDrawerOpen(false);
        onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="bg-transparent border-0 shadow-none p-0 rounded-none gap-0 overflow-visible w-full max-w-[700px] sm:max-w-[700px]"
      >
        <div className="relative w-full">
          {/* Отдельная плашка комментариев: по z под постом (z-0 на десктопе), выезжает из-под него вправо без фейда */}
          <aside
            aria-hidden={!drawerOpen}
            className={[
              "absolute inset-y-0 right-0 lg:inset-y-[2px] lg:right-[2px] flex flex-col overflow-hidden rounded-[20px] border border-post-stroke bg-card",
              "w-full sm:w-[360px] lg:w-[350px]",
              "z-20 lg:z-0",
              "transition-[transform,opacity] lg:transition-[transform,box-shadow] duration-300 ease-out",
              drawerOpen
                ? "translate-x-0 lg:translate-x-[157px] opacity-100 pointer-events-auto shadow-[0_22px_27px_rgba(0,0,0,0.5)] delay-[80ms]"
                : "translate-x-0 max-lg:opacity-0 lg:opacity-100 pointer-events-none shadow-none delay-0",
            ].join(" ")}
          >
            <div className="flex items-center justify-between border-b border-post-stroke/60 px-4 py-3.5 lg:pl-14">
              <h2 className="text-base font-bold tracking-tight text-post-text">
                Комментарии
              </h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="lg:hidden rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground"
                aria-label="Скрыть комментарии"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 lg:pl-14">
              <CommentSection postId={post.id} authorId={post.author_id} showHeader={false} />
            </div>
          </aside>

          {/* Карточка поста: поверх плашки (z-10), выглядит как обычный пост и плавно сдвигается влево */}
          <div
            className={[
              "relative z-10 w-full max-h-[90vh] overflow-y-auto",
              "bg-card border border-post-stroke shadow-[0_22px_27px_rgba(0,0,0,0.5)] rounded-[20px]",
              "transition-transform duration-300 ease-out",
              drawerOpen ? "lg:-translate-x-[155px]" : "translate-x-0",
            ].join(" ")}
          >
            <DialogClose
              data-slot="dialog-close"
              className="absolute top-4 right-4 z-20 bg-[#272e3e] p-1.5 rounded-xs transition-all duration-300 opacity-0 hover:opacity-100 hover:bg-[#323b4f] hover:scale-[1.05] disabled:pointer-events-none"
            >
              <X className="size-4 text-white drop-shadow-[0_0_10px_rgba(255,255,255,0.9)]" />
              <span className="sr-only">Close</span>
            </DialogClose>

            {/* Медиа (верхняя часть). Адаптивная высота под контент, без обрезки. */}
            <div className="relative">
          {post.media_status === "processing" ? (
            <div className="flex w-full flex-col items-center justify-center gap-2 bg-[#1d222d] rounded-[14px] border-4 border-[#272e3e] min-h-[200px]">
              <Loader2 className="h-6 w-6 animate-spin text-white" />
              <span className="text-sm text-muted-foreground">
                Медиа загружается…
              </span>
            </div>
          ) : post.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={post.image_url}
              alt={post.title}
              className="w-full max-h-[60vh] rounded-[14px] border-4 border-[#272e3e] object-contain"
            />
          ) : post.video_url ? (
            <video
              src={post.video_url}
              controls
              playsInline
              muted
              className="w-full max-h-[60vh] rounded-[14px] border-4 border-[#272e3e]"
            />
          ) : post.media_status === "failed" ? (
            <div className="flex w-full flex-col items-center justify-center gap-2 bg-[#1d222d] rounded-[14px] border-4 border-[#272e3e] min-h-[200px]">
              <AlertCircle className="h-5 w-5 text-destructive" />
              <span className="text-sm text-muted-foreground">
                Не удалось загрузить медиа
              </span>
            </div>
          ) : (
            <div className="w-full bg-[#1d222d] rounded-[14px] border-4 border-[#272e3e] min-h-[200px]" />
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
                  <AvatarFallback className="avatar-inset bg-[#272e3e] text-sm">
                    {post.author_name.slice(0, 1).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
              </Link>
              <div className="flex flex-col">
                <Link
                  href={`/user/${post.author_id}`}
                  className="font-medium transition-colors hover:text-white hover:underline"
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
                onClick={(e) => {
                  e.stopPropagation();
                  setDrawerOpen((prev) => !prev);
                }}
                className={[
                  "flex items-center gap-1.5 rounded-full px-2 py-1 text-base transition-colors hover:text-white bg-transparent border-none",
                  drawerOpen ? "text-white" : "text-muted-foreground",
                ].join(" ")}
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
              {(isAuthor || (user && user.is_admin)) && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={remove.isPending}
                  onClick={() => setDeleteConfirmOpen(true)}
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
        </div>
        </div>

      </DialogContent>
    </Dialog>

    {/* Подтверждение удаления публикации */}
    {deleteConfirmOpen && (
      <Dialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
      >
        <DialogContent className="bg-card border border-post-stroke rounded-[20px] p-6">
          <DialogTitle>Вы действительно хотите удалить пост</DialogTitle>
          <DialogDescription>
            Его восстановление будет невозможным
          </DialogDescription>
          <DialogFooter>
            <Button
              onClick={() => setDeleteConfirmOpen(false)}
              variant="outline"
            >
              Отмена
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => {
                setDeleteConfirmOpen(false);
                remove.mutate();
              }}
            >
              {remove.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "Удалить"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )}
    </>
  );
}
