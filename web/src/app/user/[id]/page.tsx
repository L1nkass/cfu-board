"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ProfileView } from "@/components/profile-view";
import { useAuth } from "@/lib/auth";
import { fetchUser, qk } from "@/lib/queries";

export default function UserPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const { user } = useAuth();
  const query = useQuery({
    queryKey: qk.user(id),
    queryFn: () => fetchUser(id),
    enabled: Number.isInteger(id) && id > 0,
  });

  if (!Number.isInteger(id) || id <= 0) {
    return <main className="simple-page empty">Некорректный идентификатор пользователя.</main>;
  }
  if (query.isLoading) return <main className="simple-page loading">Загрузка профиля…</main>;
  if (query.isError || !query.data) return <main className="simple-page empty">Пользователь не найден.</main>;

  if (user?.id === query.data.id) {
    return (
      <main>
        <ProfileView profile={query.data} />
        <p style={{ textAlign: "center" }}><Link className="back-link" href="/profile">Полные настройки своего профиля</Link></p>
      </main>
    );
  }

  return <ProfileView profile={query.data} isOwn={false} />;
}
