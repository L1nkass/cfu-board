"use client";

import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, ShieldCheck, Upload, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { PostCard } from "@/components/post-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { fetchUserPosts, qk, uploadAvatar } from "@/lib/queries";
import type { Post, SuccessResponse } from "@/lib/types";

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

/** Шапка профиля + сетка публикаций автора. */
export function ProfileView({
  profile,
  isOwn,
}: {
  profile: ProfileHead;
  isOwn?: boolean;
}) {
  const queryClient = useQueryClient();
  const { reloadUser } = useAuth();
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const { data: posts, isLoading } = useQuery({
    queryKey: qk.userPosts(profile.id),
    queryFn: () => fetchUserPosts(profile.id),
    // Пока медиа хотя бы одного поста обрабатывается — подтягиваем обновления,
    // чтобы карточка автоматически сменила плейсхолдер на готовый файл.
    refetchInterval: (query) => {
      const data = query.state.data as Post[] | undefined;
      return data?.some((post) => post.media_status === "processing")
        ? 3000
        : false;
    },
  });

  const resend = async () => {
    try {
      await api<SuccessResponse>("/resend-verification", {
        method: "POST",
        json: { email: profile.email },
        noRefresh: true,
      });
      toast.success("Письмо отправлено (если аккаунт не подтверждён)");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось отправить");
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadAvatarFile(file);
  };

  const uploadAvatarFile = async (file: File) => {
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("avatar", file);

      await uploadAvatar(formData);

      await reloadUser();
      queryClient.invalidateQueries({ queryKey: qk.userPosts(profile.id) });
      toast.success("Аватар обновлён");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Не удалось обновить аватар",
      );
    } finally {
      setUploading(false);
    }
  };

  const avatarButton = (
    <button
      onClick={() => fileInput.current?.click()}
      disabled={!isOwn || uploading}
      aria-label="Сменить аватар"
      className="absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-2 ring-background transition-opacity disabled:opacity-50 disabled:pointer-events-none hover:opacity-90"
    >
      {uploading ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : (
        <Upload className="h-3 w-3" />
      )}
    </button>
  );

  return (
    <main className="account-profile-layout relative z-10">
      <div className="account-profile-feed">
        <section className="rounded-[20px] bg-card p-5 shadow-[0_22px_27px_rgba(0,0,0,0.5)]">
          <div className="flex flex-wrap items-center gap-5">
            <div className="relative group">
              <Avatar className="account-profile-avatar h-20 w-20 border-4 border-[#323b4f]">
                <AvatarImage src={profile.avatar_url || undefined} />
                <AvatarFallback className="bg-[#272e3e] text-2xl">
                  {profile.username.slice(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              {isOwn && avatarButton}
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold">{profile.username}</h1>
                {profile.is_verified && (
                  <Badge
                    variant="outline"
                    className="gap-1 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                  >
                    <BadgeCheck className="h-3.5 w-3.5" /> Подтверждён
                  </Badge>
                )}
                {profile.is_admin && (
                  <Badge
                    variant="outline"
                    className="gap-1 border-[#ffe066]/50 text-[#ffe066]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> Админ
                  </Badge>
                )}
              </div>
              {profile.email && (
                <span className="text-sm text-muted-foreground">
                  {profile.email}
                </span>
              )}
              <span className="text-sm text-muted-foreground">
                На сайте с {formatDate(profile.created_at)} · Публикаций:{" "}
                {profile.posts_count}
              </span>
            </div>
          </div>

          {isOwn && !profile.is_verified && (
            <Alert className="mt-4 flex flex-wrap items-center gap-3 border-amber-500/30 bg-amber-500/10">
              <AlertDescription className="flex flex-wrap items-center gap-3 text-amber-600 dark:text-amber-400">
                Email не подтверждён — публиковать пока нельзя.
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={resend}
                  className="border border-[#323b4f] bg-[#272e3e]"
                >
                  Отправить письмо ещё раз
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </section>

        <section className="mt-8">
          <h2 className="mb-4 text-lg font-semibold">Публикации</h2>
          {isLoading ? (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="aspect-[4/3] rounded-[20px] bg-card" />
              ))}
            </div>
          ) : !posts || posts.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">
              Публикаций пока нет.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {posts.map((post) => (
                <PostCard key={post.id} post={post} />
              ))}
            </div>
          )}
        </section>
      </div>

      <aside className="account-profile-panel text-center" aria-label="Панель профиля">
        <div className="relative inline-block">
          <Avatar className="account-profile-avatar mx-auto h-[120px] w-[120px] border-4 border-[#323b4f]">
            <AvatarImage src={profile.avatar_url || undefined} alt={profile.username} />
            <AvatarFallback className="bg-[#272e3e] text-4xl">
              {profile.username.slice(0, 1).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          {isOwn && (
            <div className="absolute bottom-0 right-0 mt-2">
              {avatarButton}
            </div>
          )}
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleFileSelect}
        />
        <h2 className="mt-4 text-[clamp(2rem,2.3vw,2.8rem)] leading-tight font-bold">
          {profile.username}
        </h2>
        <span className="mt-1 block text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
          {profile.is_verified ? "в сети" : "не подтверждён"}
        </span>
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          Публикаций: {profile.posts_count}
        </p>
        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#323b4f] pt-4">
          <div>
            <strong className="block">{profile.posts_count}</strong>
            <span className="text-[9px] uppercase tracking-[0.12em] text-muted-foreground">публикации</span>
          </div>
          <div>
            <strong className="block">{profile.is_verified ? "Да" : "Нет"}</strong>
            <span className="text-[9px] uppercase tracking-[0.12em] text-muted-foreground">верификация</span>
          </div>
        </div>
      </aside>
    </main>
  );
}
