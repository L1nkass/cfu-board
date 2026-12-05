"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { CommentsLink } from "@/components/comments-link";
import { LikeButton } from "@/components/like-button";
import { PostFrame } from "@/components/post-frame";
import { StatusBadge } from "@/components/status-badge";
import { ViewsCount } from "@/components/views-count";
import { timeAgo } from "@/lib/format";
import type { Post } from "@/lib/types";

/** Карточка поста для сетки ленты (оригинальный макет: медио 70% + низ). */
export function PostCard({ post }: { post: Post }) {
  const showStatus = post.status !== "approved";
  // Локальный счётчик просмотров — мгновенно обновляется после лайка
  // (бэк отдаёт свежий views_count в ответе POST /likes).
  const [views, setViews] = useState(post.views_count);
  useEffect(() => {
    setViews(post.views_count);
  }, [post.views_count]);

  return (
    <article className="group relative aspect-[4/3] overflow-hidden rounded-[var(--radius-lg)] bg-[var(--surface-card)] shadow-[var(--shadow-deep)] transition-transform duration-300 hover:-translate-y-1">
      <PostFrame />

      {/* Медиа (верхние 70%). */}
      <Link
        href={`/post/${post.id}`}
        className="absolute inset-x-0 top-0 z-10 block h-[var(--card-image-height)] overflow-hidden rounded-[var(--radius-lg)]"
        aria-label={post.title}
      >
        {post.media_status === "processing" ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#1d222d] p-6 dark:bg-[#1d222d] overflow-hidden rounded-[var(--radius-lg)]">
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
            className="block h-full w-full object-cover overflow-hidden rounded-[var(--radius-lg)]"
            loading="lazy"
          />
        ) : post.video_url ? (
          <video
            src={post.video_url}
            className="block h-full w-full object-cover overflow-hidden rounded-[var(--radius-lg)]"
            muted
            preload="metadata"
          />
        ) : post.media_status === "failed" ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#1d222d] p-6 dark:bg-[#1d222d] overflow-hidden rounded-[var(--radius-lg)]">
            <AlertCircle className="h-5 w-5 text-destructive" />
            <span className="text-center text-sm text-muted-foreground">
              Медиа не загрузилось
            </span>
          </div>
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[#1d222d] p-6 dark:bg-[#1d222d] overflow-hidden rounded-[var(--radius-lg)]">
            <span className="line-clamp-3 text-center text-lg font-semibold text-muted-foreground">
              {post.title}
            </span>
          </div>
        )}
      </Link>

      {/* Статус модерации (для pending/rejected своих постов). */}
      {showStatus && (
        <div className="absolute top-3 right-4 z-30">
          <StatusBadge status={post.status} />
        </div>
      )}

      {/* Нижняя зона: аватар, заголовок, счётчики. */}
      <div className="absolute inset-x-0 bottom-0 top-[var(--card-image-height)] z-30">
        <Link
          href={`/user/${post.author_id}`}
          className={`absolute -top-[calc(var(--card-avatar-size)/2)] left-5 block size-[var(--card-avatar-size)] rounded-full overflow-hidden transition-transform hover:scale-105`}
          aria-label={`Профиль ${post.author_name}`}
          onClick={(e) => e.stopPropagation()}
        >
          <Avatar className="size-[var(--card-avatar-size)] border-[var(--stroke)] border-[var(--surface-deep)] bg-[var(--surface-card)]">
            <AvatarImage src={post.author_avatar || undefined} alt={post.author_name} />
            <AvatarFallback className="bg-[#272e3e] text-xl text-foreground">
              {post.author_name.slice(0, 1).toUpperCase()}
            </AvatarFallback>
          </Avatar>
        </Link>

        <div className="flex h-full flex-col justify-center gap-1 pr-4 pl-24">
          <Link
            href={`/post/${post.id}`}
            className="line-clamp-1 font-semibold text-foreground transition-colors group-hover:text-[#ffe066]"
          >
            {post.title}
          </Link>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs text-muted-foreground">
              <Link
                href={`/user/${post.author_id}`}
                className="font-medium text-foreground/80 transition-colors hover:text-[#ffe066] hover:underline"
                onClick={(e) => e.stopPropagation()}
              >
                {post.author_name}
              </Link>{" "}
              · {timeAgo(post.created_at)}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <ViewsCount count={views} />
              <LikeButton
                postId={post.id}
                likesCount={post.likes_count}
                liked={post.liked_by_me}
                onDone={(_likes, _liked, viewsCount) => setViews(viewsCount)}
              />
              <CommentsLink postId={post.id} count={post.comments_count} />
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
