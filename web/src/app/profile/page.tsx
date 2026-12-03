"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ProfileView } from "@/components/profile-view";
import { useAuth } from "@/lib/auth";
import { fetchMe, qk } from "@/lib/queries";

export default function ProfilePage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const profile = useQuery({
    queryKey: qk.me,
    queryFn: fetchMe,
    enabled: !loading && !!user,
  });

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  if (loading) return <main className="simple-page loading">Загрузка профиля…</main>;
  if (!user) return <main className="simple-page loading">Перенаправление…</main>;
  if (profile.isLoading) return <main className="simple-page loading">Загрузка профиля…</main>;
  if (profile.isError || !profile.data) return <main className="simple-page empty">Профиль не загрузился.</main>;
  return <ProfileView profile={profile.data} isOwn />;
}
