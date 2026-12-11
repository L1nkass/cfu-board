"use client";

import { Fragment } from "react";
import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { fetchOnlineUsers, qk } from "@/lib/queries";
import type { OnlineUser } from "@/lib/types";

/** Сколько ников показывать в блоке. */
const DEFAULT_LIMIT = 24;

function OnlineUserLink({ user }: { user: OnlineUser }) {
  return (
    <a
      href={`/user/${user.id}`}
      className="text-sm font-medium text-foreground transition-colors hover:text-primary"
    >
      {user.username}
    </a>
  );
}

/**
 * Компактный блок «Кто сейчас на сайте»: надпись + ники пользователей,
 * бывших активны за последние 5 минут. Данные подтягиваются с
 * GET /users/online и обновляются каждые 30 секунд.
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

  const list = (users ?? []).slice(0, limit);

  if (isLoading) {
    return (
      <section className="mb-6">
        <Card className="h-10">
          <div className="h-3.5 w-40 rounded-full bg-muted animate-pulse" />
        </Card>
      </section>
    );
  }

  return (
    <section className="mb-6">
      <Card className="flex-row items-center gap-2.5 px-4 py-2.5">
        <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold">
          <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Сейчас на сайте
        </span>
        <span className="text-muted-foreground" aria-hidden="true">
          ·
        </span>
        <div className="flex flex-wrap items-center gap-x-2">
          {list.map((user) => (
            <Fragment key={user.id}>
              <OnlineUserLink user={user} />
            </Fragment>
          ))}
          {list.length === 0 && (
            <span className="text-sm text-muted-foreground">никто нет</span>
          )}
        </div>
      </Card>
    </section>
  );
}
