"use client";

import { useState } from "react";
import { Eye, Heart, MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import { timeAgo } from "@/lib/format";
import type { Post } from "@/lib/types";
import { PostModal } from "@/components/post-modal";

export type PostCardProps = {
  post: Post;
  className?: string;
};

/**
 * Карточка поста (перенесена из проекта в Downloads и адаптирована под cfu-board).
 * При клике открывает всплывающее окно PostModal вместо перехода на /post/:id,
 * чтобы лента оставалась на фоне.
 */
export function PostCard({ post, className }: PostCardProps) {
  const [modalOpen, setModalOpen] = useState(false);

  const stats = [
    { icon: Eye, value: post.views_count, label: `${post.views_count} просмотров` },
    { icon: Heart, value: post.likes_count, label: `${post.likes_count} лайков` },
    { icon: MessageSquare, value: post.comments_count, label: `${post.comments_count} комментариев` },
  ];

  const coverSrc = post.image_url ?? post.video_url ?? "/placeholder.svg";
  const avatarSrc = post.author_avatar ?? "/placeholder.svg";

  return (
    <>
      <article
        onClick={() => setModalOpen(true)}
        className={cn(
          "cursor-pointer [container-type:inline-size] @container w-full max-w-120 overflow-hidden rounded-[20px] border-2 border-post-stroke bg-post-card shadow-[0_20px_40px_-20px_rgb(0_0_0/0.6)] transition-transform duration-200 hover:-translate-y-0.5",
          className,
        )}
      >
        <img
          src={coverSrc}
          alt={post.title}
          className="mx-2.5 mt-2.5 block aspect-[460/240] w-[calc(100%-20px)] rounded-[14px] border-4 border-post-stroke bg-post-cover object-cover"
        />

        <div className="relative flex flex-col gap-3 pt-2.5 pr-6 pb-5.5 pl-5">
          <img
            src={avatarSrc}
            alt=""
            aria-hidden="true"
            className="absolute -top-[12cqw] left-5 aspect-square w-[18cqw] min-w-15 rounded-full border-4 border-post-stroke bg-post-cover object-cover shadow-[0_0_0_3px_var(--post-card)]"
          />

          <h2 className="pl-[20cqw] text-[clamp(17px,4.2cqw,21px)] leading-snug font-bold text-balance text-post-text">
            {post.title}
          </h2>

          <div className="flex items-center justify-between gap-3 pl-[20cqw]">
            <p className="truncate text-sm leading-relaxed font-semibold text-post-muted">
              {post.author_name} · <time dateTime={post.created_at}>{timeAgo(post.created_at)}</time>
            </p>

            <ul className="flex items-center gap-4 text-sm font-semibold text-post-muted">
              {stats.map(({ icon: Icon, value, label }) => (
                <li key={label} aria-label={label} className="flex items-center gap-1.5">
                  <Icon className="size-4.5 shrink-0" aria-hidden="true" />
                  <span aria-hidden="true">{value}</span>
                </li>
              ))}
            </ul>
          </div>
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
