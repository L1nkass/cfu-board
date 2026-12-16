"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Upload, Loader2, Heart, Eye, Settings } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { formatCompact, formatDate } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VerifiedBadge } from "@/components/verified-badge";
import { AdminBadge } from "@/components/admin-badge";
import { AddPostButton } from "@/components/add-post-button";
import { PostCard } from "@/components/post-card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
} from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import {
  qk,
  uploadAvatar,
  fetchUserStats,
  fetchUserPosts,
  changeEmail,
} from "@/lib/queries";
import type { SuccessResponse } from "@/lib/types";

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
  const { reloadUser, logout } = useAuth();
  const router = useRouter();
  const [uploading, setUploading] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendEmail, setResendEmail] = useState(profile.email ?? "");
  const [changingEmail, setChangingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState(profile.email ?? "");
  const fileInput = useRef<HTMLInputElement>(null);
  const [panelAnimating, setPanelAnimating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Анимация выезда плашки профиля из-за края страницы запускается один раз при монтировании.
  useEffect(() => {
    const timer = setTimeout(() => {
      setPanelAnimating(true);
    }, 50);

    return () => clearTimeout(timer);
  }, []);

  const resend = async () => {
    const email = resendEmail.trim();
    if (!email) {
      toast.error("Введите email");
      return;
    }
    setResending(true);
    try {
      await api<SuccessResponse>("/resend-verification", {
        method: "POST",
        json: { email },
        noRefresh: true,
      });
      toast.success("Если аккаунт с таким email существует и не подтверждён, письмо отправлено");
      await reloadUser();
      setResendEmail(profile.email ?? "");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось отправить");
    } finally {
      setResending(false);
    }
  };

  const handleChangeEmail = async () => {
    const email = newEmail.trim();
    if (!email) {
      toast.error("Введите email");
      return;
    }
    setChangingEmail(true);
    try {
      await changeEmail(email);
      toast.success("Email изменён. Подтвердите новый адрес — письмо отправлено");
      await reloadUser();
      setResendEmail(email);
      setNewEmail(email);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось изменить email");
    } finally {
      setChangingEmail(false);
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

  const handleLogout = async () => {
    await logout();
    router.push("/login");
  };

  const { data: stats } = useQuery({
    queryKey: qk.userStats(profile.id),
    queryFn: () => fetchUserStats(profile.id),
    enabled: !!profile.id,
  });

  const totalLikes = stats?.likes_count ?? 0;
  const totalViews = stats?.views_count ?? 0;

  const { data: userPosts, isLoading: postsLoading } = useQuery({
    queryKey: qk.userPosts(profile.id),
    queryFn: () => fetchUserPosts(profile.id),
    enabled: !!profile.id,
  });

  return (
    <main className={`account-profile-layout relative z-10 ${!isOwn ? "account-profile-layout--mirrored" : ""}`}>
      <aside
  className={`
    account-profile-panel text-center
    ${panelAnimating ? '' : isOwn ? 'account-profile-panel-initial' : 'account-profile-panel-initial--from-left'}
    ${panelAnimating
      ? `account-profile-panel-animate ${isOwn ? 'account-profile-panel-animate--from-right' : 'account-profile-panel-animate--from-left'}`
      : ''
    }
  `}
  aria-label="Панель профиля"
>
        <div className="flex items-center justify-center gap-4 mb-6">
          <div className="relative shrink-0">
            <Avatar className="account-profile-avatar h-[120px] w-[120px] border-4 border-[#323b4f]">
              <AvatarImage src={profile.avatar_url || undefined} alt={profile.username} />
              {!profile.avatar_url && isOwn ? (
                <div className="flex h-full w-full items-center justify-center">
                  <button
                    onClick={() => fileInput.current?.click()}
                    disabled={uploading}
                    aria-label="Добавить аватар"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors disabled:opacity-50 disabled:pointer-events-none"
                  >
                    {uploading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4" />
                    )}
                  </button>
                </div>
              ) : (
                <AvatarFallback className="avatar-inset bg-[#272e3e] text-4xl">
                  {profile.username.slice(0, 1).toUpperCase()}
                </AvatarFallback>
              )}
            </Avatar>

            {profile.is_admin ? (
              <AdminBadge className="absolute bottom-0 right-0 h-8 w-8" onClick={() => toast("Это аккаунт админа")} />
            ) : profile.is_verified ? (
              <VerifiedBadge className="absolute bottom-0 right-0 h-8 w-8" onClick={() => toast("Аккаунт подтверждён")} />
            ) : null}
          </div>
          <div className="flex flex-col justify-center h-full min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="flex-1 min-w-0 text-[clamp(1.25rem,4vw,2.25rem)] leading-tight font-bold overflow-wrap-anywhere">
                {profile.username}
              </h2>
              {isOwn && (
                <button
                  onClick={() => setSettingsOpen(!settingsOpen)}
                  aria-label={settingsOpen ? "Свернуть настройки" : "Развернуть настройки"}
                  className={`settings-gear shrink-0 p-1 rounded text-muted-foreground hover:text-white hover:bg-white/10 transition-all ${settingsOpen ? "settings-gear--rotated" : ""}`}
                >
                  <Settings className="h-4 w-4" />
                </button>
              )}
            </div>
            <span className="mt-1 block text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              {profile.is_verified ? "в сети" : "не подтверждён"}
            </span>
            {isOwn && !profile.is_verified && (
              <div className="mt-3 flex flex-col gap-2">
                <Input
                  type="email"
                  placeholder="Введите email"
                  value={resendEmail}
                  onChange={(e) => setResendEmail(e.target.value)}
                  className="w-full text-sm"
                />
                <Button
                  onClick={resend}
                  disabled={resending}
                  className="w-full bg-white text-[#141722] hover:bg-[#f1f1f1] disabled:opacity-60 disabled:pointer-events-none"
                >
                  {resending ? "Отправка…" : "Отправить письмо ещё раз"}
                </Button>
              </div>
            )}

            {isOwn && (
              <div className={`settings-panel ${settingsOpen ? "settings-panel--open" : "settings-panel--closed"}`}>
                <div className="mt-4 pt-4 border-t border-[#323b4f] flex flex-col gap-2">
                  <span className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                    Сменить email
                  </span>
                  <Input
                    type="email"
                    placeholder="Новый email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    className="w-full text-sm"
                  />
                  <Button
                    onClick={handleChangeEmail}
                    disabled={changingEmail}
                    className="w-full bg-white text-[#141722] hover:bg-[#f1f1f1] disabled:opacity-60 disabled:pointer-events-none"
                  >
                    {changingEmail ? "Смена…" : "Сменить email"}
                  </Button>
                </div>

                <div className="mt-3 flex flex-col gap-1">
                  <span className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                    Аккаунт создан
                  </span>
                  <span className="text-sm">
                    {profile.created_at ? formatDate(profile.created_at) : "дата не указана"}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleFileSelect}
        />
        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#323b4f] pt-4">
          <div className="flex flex-col items-center gap-1">
            <Heart className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <strong className="block text-sm">{formatCompact(totalLikes)}</strong>
          </div>
          <div className="flex flex-col items-center gap-1">
            <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <strong className="block text-sm">{formatCompact(totalViews)}</strong>
          </div>
        </div>

        {isOwn && (
          <Dialog>
            <DialogTrigger asChild>
              <Button
                className="w-full mt-6 bg-[#e7eaf4] border border-[#e7eaf4] text-[#1a1a1a] hover:bg-transparent hover:text-white hover:border-[#ff4d4d] hover:scale-[1.05] hover:drop-shadow-[0_0_12px_rgba(255,60,60,0.95),0_0_22px_rgba(255,60,60,0.55)] transition-all duration-300"
              >
                ВЫЙТИ
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Выход из аккаунта</DialogTitle>
                <DialogDescription>Вы действительно хотите выйти из аккаунта?</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline">Отмена</Button>
                </DialogClose>
                <Button variant="destructive" onClick={handleLogout}>
                  Да
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </aside>

      {postsLoading ? (
        <div className="account-profile-feed flex items-center justify-center h-[400px]">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <section className="account-profile-feed">
          <div className="account-profile-feed-inner">
            {isOwn && (
              <div className="mb-8 max-w-[720px] mx-auto">
                <AddPostButton />
              </div>
            )}
            {(userPosts ?? []).length === 0 ? (
              <div className="py-16 text-center">
                <p className="text-lg text-muted-foreground">
                  У пользователя пока нет публикаций.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-12 items-center">
                {(userPosts ?? []).map((post) => (
                  <PostCard key={post.id} post={post} className="mx-auto max-w-[720px]" />
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
