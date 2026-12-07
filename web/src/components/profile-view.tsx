"use client";

import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Upload, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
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
import { qk, uploadAvatar } from "@/lib/queries";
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
  const fileInput = useRef<HTMLInputElement>(null);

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

  const handleLogout = async () => {
    await logout();
    router.push("/login");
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
    </main>
  );
}
