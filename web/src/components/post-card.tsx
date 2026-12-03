"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { timeAgo } from "@/lib/format";
import type { Post } from "@/lib/types";
import { LikeButton } from "./like-button";

function isUsableMediaUrl(url?: string) {
  if (!url) return false;
  try {
    const origin = typeof window === "undefined" ? "http://localhost" : window.location.origin;
    const parsed = new URL(url, origin);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function PostCard({ post, account = false }: { post: Post; account?: boolean }) {
  const { user } = useAuth();
  const showStatus = post.status !== "approved" && (post.author_id === user?.id || user?.is_admin);
  const imageUrl = isUsableMediaUrl(post.image_url) ? post.image_url : undefined;
  const videoUrl = isUsableMediaUrl(post.video_url) ? post.video_url : undefined;
  const [imageFailed, setImageFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  useEffect(() => {
    setImageFailed(false);
    setAvatarFailed(false);
  }, [post.image_url, post.author_avatar, post.id]);

  return (
    <article className={`post-card${account ? " account-post-card" : ""}`} data-post-id={post.id}>
      {showStatus && (
        <span className={`post-status ${post.status}`}>
          {post.status === "pending" ? "На модерации" : "Отклонён"}
        </span>
      )}
      <Link href={`/post/${post.id}`} className="post-media" aria-label={post.title}>
        {imageUrl && !imageFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt={post.title}
            loading="lazy"
            onError={() => setImageFailed(true)}
          />
        ) : videoUrl ? (
          <video src={videoUrl} muted preload="metadata" />
        ) : (
          <div className="post-media-fallback">{post.title}</div>
        )}
      </Link>

      <Link href={`/user/${post.author_id}`} className="post-avatar" aria-label={`Профиль ${post.author_name}`}>
        {post.author_avatar && !avatarFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={post.author_avatar}
            alt=""
            onError={() => setAvatarFailed(true)}
          />
        ) : (
          <span className="avatar-fallback">{post.author_name.trim().slice(0, 1).toUpperCase()}</span>
        )}
      </Link>

      <div className="post-text">
        <div className="post-meta">
          <Link href={`/user/${post.author_id}`} className="post-author">
            {post.author_name}
          </Link>
          <div className="post-actions">
            <span title={`${post.views_count} просмотров`}>{post.views_count} 👁</span>
            <LikeButton
              postId={post.id}
              likesCount={post.likes_count}
              liked={post.liked_by_me}
              viewsCount={post.views_count}
            />
            <span>{post.comments_count} 💬</span>
            <span className="post-time">{timeAgo(post.created_at)}</span>
          </div>
        </div>
        <div className="post-content">
          <h3 className="post-title">
            <Link href={`/post/${post.id}`}>{post.title}</Link>
          </h3>
        </div>
        {showStatus && post.status === "rejected" && post.rejection_reason && (
          <p className="post-rejection">Причина: {post.rejection_reason}</p>
        )}
      </div>
    </article>
  );
}
