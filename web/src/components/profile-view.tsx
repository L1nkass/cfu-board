"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { fetchUserPosts, qk } from "@/lib/queries";
import type { SuccessResponse } from "@/lib/types";
import { AddPostButton } from "./add-post-button";
import { PostCard } from "./post-card";

export interface ProfileHead {
  id: number;
  username: string;
  avatar_url?: string;
  email?: string;
  is_verified: boolean;
  is_admin: boolean;
  created_at: string;
  posts_count: number;
}

export function ProfileView({
  profile,
  isOwn = false,
}: {
  profile: ProfileHead;
  isOwn?: boolean;
}) {
  const postsQuery = useQuery({
    queryKey: qk.userPosts(profile.id),
    queryFn: () => fetchUserPosts(profile.id),
  });
  const [resendStatus, setResendStatus] = useState("");
  const [resendPending, setResendPending] = useState(false);

  const resend = async () => {
    if (!profile.email || resendPending) return;
    setResendPending(true);
    try {
      await api<SuccessResponse>("/resend-verification", {
        method: "POST",
        json: { email: profile.email },
        noRefresh: true,
      });
      setResendStatus("Письмо отправлено повторно");
    } catch (error) {
      setResendStatus(
        error instanceof Error ? error.message : "Не удалось отправить письмо"
      );
    } finally {
      setResendPending(false);
    }
  };

  const posts = postsQuery.data ?? [];

  return (
    <main className="account-page">
      <div className="account-layout">
        <section className="account-feed">
          {isOwn && <AddPostButton />}
          {postsQuery.isLoading ? (
            <div className="loading account-loading">Загружаем публикации…</div>
          ) : postsQuery.isError ? (
            <div className="empty">Публикации профиля не загрузились.</div>
          ) : posts.length === 0 ? (
            <div className="empty">Публикаций пока нет.</div>
          ) : (
            <div className="account-post-grid">
              {posts.map((post) => (
                <PostCard key={post.id} post={post} account />
              ))}
            </div>
          )}
        </section>

        <aside className="account-panel" aria-label="Панель профиля">
          <div className="account-avatar">
            {profile.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.avatar_url} alt={profile.username} />
            ) : (
              <span className="profile-fallback">
                {profile.username.trim().slice(0, 1).toUpperCase()}
              </span>
            )}
          </div>
          <h1 className="account-name">{profile.username}</h1>
          <span className="account-status">
            {profile.is_verified ? "Подтверждён" : "Не подтверждён"}
          </span>

          {isOwn && profile.email && (
            <p className="account-bio">{profile.email}</p>
          )}
          {isOwn && !profile.is_verified && (
            <>
              <button
                className="header_link account-resend"
                type="button"
                onClick={resend}
                disabled={resendPending}
              >
                {resendPending ? "Отправляем…" : "Отправить письмо ещё раз"}
              </button>
              {resendStatus && (
                <p className="account-status-message">{resendStatus}</p>
              )}
            </>
          )}

          <div className="account-stats">
            <div className="account-stat">
              <strong>{profile.posts_count}</strong>
              <span>публикации</span>
            </div>
            <div className="account-stat">
              <strong>{profile.is_admin ? "Да" : "Нет"}</strong>
              <span>администратор</span>
            </div>
          </div>

          {profile.created_at && (
            <p className="account-registration">
              Регистрация: {formatDate(profile.created_at)}
            </p>
          )}
        </aside>
      </div>
    </main>
  );
}
