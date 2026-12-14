"use client";

import { useRef, useState, useEffect } from "react";
import { Eye, Heart, MessageSquare, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { timeAgo } from "@/lib/format";
import type { Post } from "@/lib/types";
import { PostModal } from "@/components/post-modal";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";

export type PostCardProps = {
  post: Post;
  className?: string;
  /** Задержка старта анимации Appearance (в секундах), задаётся из PostGrid. */
  animationDelay?: number;
};

/**
 * Карточка поста (перенесена из проекта в Downloads и адаптирована под cfu-board).
 * При клике открывает всплывающее окно PostModal вместо перехода на /post/:id,
 * чтобы лента оставалась на фоне.
 */
export function PostCard({ post, className, animationDelay = 0 }: PostCardProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [animating, setAnimating] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const playVideo = () => {
    videoRef.current?.play().catch(() => {
      // Автоплей может быть заблокирован браузером — игнорируем ошибку.
    });
  };
  const pauseVideo = () => {
    videoRef.current?.pause();
  };

  // Анимация появления карточки поста — выезд снизу вверх при заходе на ленту.
  useEffect(() => {
    const timer = setTimeout(() => {
      setAnimating(true);
    }, animationDelay * 1000);

    return () => clearTimeout(timer);
  }, [animationDelay]);

  const stats = [
    { icon: Eye, value: post.views_count, label: `${post.views_count} просмотров` },
    { icon: Heart, value: post.likes_count, label: `${post.likes_count} лайков` },
    { icon: MessageSquare, value: post.comments_count, label: `${post.comments_count} комментариев` },
  ];

  const coverSrc = post.image_url ?? "/placeholder.svg";
  const hasVideo = !post.image_url && !!post.video_url;

  return (
    <>
      <article
        onClick={() => setModalOpen(true)}
        onMouseEnter={playVideo}
        onMouseLeave={pauseVideo}
        className={cn(
          "cursor-pointer [container-type:inline-size] @container w-full overflow-hidden rounded-[20px] border-4 border-[#272e3e] bg-card shadow-[0_20px_40px_-20px_rgb(0_0_0/0.6)] transition-transform duration-200 hover:-translate-y-0.5",
          animating ? "post-card-animate" : "post-card-initial",
          className,
        )}
      >
        {post.image_url ? (
          <img
            src={coverSrc}
            alt=""
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = "none";
            }}
            className="mx-2.5 mt-2.5 block aspect-[460/240] w-[calc(100%-20px)] rounded-[14px] border-4 border-[#272e3e] bg-post-cover object-cover"
          />
        ) : hasVideo ? (
          <div
            className="mx-2.5 mt-2.5 block aspect-[460/240] w-[calc(100%-20px)] rounded-[14px] border-4 border-[#272e3e] bg-post-cover relative overflow-hidden"
          >
            <video
              ref={videoRef}
              src={post.video_url}
              autoPlay
              muted
              playsInline
              loop
              preload="metadata"
              onError={(e) => {
                (e.target as HTMLVideoElement).style.display = "none";
              }}
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute bottom-2 right-2 flex items-center gap-1.5 bg-black/60 px-2 py-0.5 rounded-md text-white text-xs font-semibold backdrop-blur-sm border border-white/10">
              <Play className="h-3 w-3" />
              <span>Видео</span>
            </div>
          </div>
        ) : (
          <img
            src="/placeholder.svg"
            alt=""
            className="mx-2.5 mt-2.5 block aspect-[460/240] w-[calc(100%-20px)] rounded-[14px] border-4 border-[#272e3e] bg-post-cover object-cover"
          />
        )}

        <div className="relative flex flex-col gap-3 pt-2.5 pr-6 pb-5.5 pl-5">
          <Avatar
            className="absolute -top-[6cqw] left-5 size-[18cqw] min-size-15 rounded-full border-4 border-[#272e3e] bg-post-cover shadow-[0_0_0_3px_var(--post-card)]"
          >
            {post.author_avatar ? (
              <AvatarImage src={post.author_avatar} alt={post.author_name} />
            ) : (
              <AvatarFallback className="avatar-inset bg-[#272e3e] text-lg text-foreground">
                {post.author_name.slice(0, 1).toUpperCase()}
              </AvatarFallback>
            )}
          </Avatar>

          <h2 className="pl-[20cqw] text-[clamp(17px,4.2cqw,21px)] leading-snug font-bold text-balance text-post-text">
            {post.title}
          </h2>

          <p className="truncate text-sm leading-relaxed font-semibold text-post-muted pl-[20cqw]">
            {post.author_name} · <time dateTime={post.created_at}>{timeAgo(post.created_at)}</time>
          </p>
          {post.status === "rejected" ? (
            <Badge variant="destructive" className="pl-[20cqw] mt-0.5">
              Отклонено
            </Badge>
          ) : (
            <div className="flex items-center gap-2 text-sm font-semibold text-post-muted pl-[20cqw] mt-0.5">
              <ul className="flex items-center gap-2">
                {stats.map(({ icon: Icon, value, label }) => (
                  <li key={label} aria-label={label} className="flex items-center gap-1.5">
                    <Icon className="size-4.5 shrink-0" aria-hidden="true" />
                    <span aria-hidden="true">{value}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </article>

      <PostModal
        postId={post.id}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}
