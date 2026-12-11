"use client";

import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { fetchOnlineUsers, qk } from "@/lib/queries";
import type { OnlineUser } from "@/lib/types";

/** Окно активности (минут), в течение которого пользователь считается онлайн. */
const ONLINE_WINDOW_MIN = 5;

/** Сколько аватаров показывать в блоке (остальные учтены в счётчике). */
const DEFAULT_LIMIT = 24;

/** Склонение «пользователь(-я/-тей)» по-русски. */
function ruUsers(n: number): string {
  const n100 = n % 100;
  const n10 = n % 10;
  if (n10 === 1 && n100 !== 11) {
    return "пользователь";
  }
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 > 20)) {
    return "пользователя";
  }
  return "пользователей";
}

function OnlineUserItem({ user }: { user: OnlineUser }) {
  return (
    <a
      href={`/user/${user.id}`}
      title={user.username}
      className={cn(
        "flex flex-col items-center gap-1.5 transition-transform duration-200 hover:scale-105",
      )}
    >
      <Avatar className="size-9">
        {user.avatar_url ? (
          <AvatarImage src={user.avatar_url} alt={user.username} />
        ) : (
          <AvatarFallback className="bg-[#272e3e] text-lg text-foreground">
            {user.username.slice(0, 1).toUpperCase()}
          </AvatarFallback>
        )}
      </Avatar>
      <span
        className="w-[80px] text-[11px] leading-tight font-medium text-foreground truncate text-center"
        aria-label={user.username}
      >
        {user.username}
      </span>
      {user.is_verified && (
        <Badge
          variant="outline"
          className="w-[80px] text-[10px] text-center"
          title="Подтверждённый пользователь"
        >
          Подтверждён
        </Badge>
      )}
    </a>
  );
}

/**
 * Блок «Кто сейчас на сайте»: аватары и имена пользователей, бывших активны
 * за последние ONLINE_WINDOW_MIN минут. Данные подтягиваются с GET /users/online
 * и обновляются каждые 30 секунд.
 */
export function OnlineUsers({
  limit = DEFAULT_LIMIT,
}: {
  limit?: number;
} = {}) {
  const { data: users, isLoading } = useQuery({
    queryKey: qk.online,
    queryFn: fetchOnlineUsers,
    refetchInterval: 30_000,
  });

  const list = users ?? [];
  const shown = list.slice(0, limit);

  if (isLoading) {
    return (
      <section className="mb-6">
        <Card className="h-24">
          <CardContent className="px-6 pt-4 pb-3">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-full bg-muted animate-pulse" />
              <div className="flex-1 space-y-1.5">
                <div className="h-4 w-32 rounded-full bg-muted animate-pulse" />
                <div className="h-3 w-20 rounded-full bg-muted animate-pulse" />
              </div>
            </div>
          </CardContent>
        </Card>
      </section>
    );
  }

  return (
    <section className="mb-6">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
            Сейчас на сайте
          </CardTitle>
          <CardDescription>
            {list.length} {ruUsers(list.length)} активны за последние{" "}
            {ONLINE_WINDOW_MIN} мин.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-6 pb-4">
          {shown.length > 0 ? (
            <div className="flex flex-wrap items-center gap-3">
              {shown.map((user) => (
                <OnlineUserItem key={user.id} user={user} />
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground text-center">
              Никто нет онлайн
            </p>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
