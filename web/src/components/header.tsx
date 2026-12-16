"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Users } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import {
  fetchPendingCount,
  fetchRejectedPostsCount,
  fetchOnlineUsers,
  qk,
} from "@/lib/queries";

type Theme = "dark" | "light";

function readTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  return (localStorage.getItem("cfu_theme") as Theme) ?? "dark";
}

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("dark");
  useEffect(() => setTheme(readTheme()), []);

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";

    if (next === "light") {
      toast.info("Светлая тема ещё в разработке");
      return;
    }

    setTheme(next);
    localStorage.setItem("cfu_theme", next);
    document.documentElement.classList.toggle("dark", next === "dark");
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Переключить тему"
      className="group flex cursor-pointer items-center justify-center bg-transparent p-0 outline-none"
    >
      {theme === "dark" ? (
        // Оригинальная луна из style.css/index.html (moon-svg).
        <svg
          className="moon-svg h-[42px] w-[42px] fill-white opacity-80 transition-all duration-[400ms] [transition-timing-function:cubic-bezier(0.25,1,0.5,1)] group-hover:scale-[1.12] group-hover:fill-[#ffe066] group-hover:opacity-100 group-hover:drop-shadow-[0_0_10px_rgba(255,224,102,0.85)]"
          viewBox="0 0 1534.87 1814.73"
          aria-hidden
        >
          <path d="m150.56,516.7c15.97,100.09,73.34,186.29,153.88,240.68-79.78,55.49-135.96,142.47-150.56,242.78-15.97-100.09-73.34-186.29-153.88-240.68,79.78-55.49,135.96-142.47,150.56-242.78Z" />
          <path d="m1374.37,836.63c0,400.56-324.72,725.28-725.28,725.28-261.55,0-490.78-138.45-618.36-346.12,92.8,76.34,211.59,122.09,341.13,122.09,296.94,0,537.66-240.71,537.66-537.66S668.8,262.57,371.86,262.57c-79.08,0-154.19,17.08-221.78,47.72,129.99-123.27,305.68-198.93,499.01-198.93,400.56,0,725.28,324.72,725.28,725.28Z" />
          <path d="m1372.47,1304.5c16.85,105.64,77.41,196.61,162.4,254.01-84.2,58.57-143.49,150.36-158.89,256.22-16.85-105.64-77.41-196.61-162.4-254.01,84.2-58.57,143.49-150.36,158.89-256.22Z" />
          <path d="m1370.54,0c7.18,44.98,32.96,83.71,69.14,108.15-35.85,24.94-61.09,64.02-67.65,109.09-7.18-44.98-32.96-83.71-69.14-108.15,35.85-24.94,61.09-64.02,67.65-109.09Z" />
        </svg>
      ) : (
        <svg
          className="h-[42px] w-[42px] fill-[#f5a623] transition-all duration-[400ms] group-hover:scale-[1.12] group-hover:drop-shadow-[0_0_10px_rgba(255,224,102,0.85)]"
          viewBox="0 0 24 24"
          aria-hidden
        >
          <circle cx="12" cy="12" r="5" />
          {Array.from({ length: 8 }).map((_, i) => (
            <rect
              key={i}
              x="11.25"
              y="1.5"
              width="1.5"
              height="4"
              rx="0.75"
              transform={`rotate(${i * 45} 12 12)`}
            />
          ))}
        </svg>
      )}
    </button>
  );
}

export function SiteHeader() {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const isOwn = !!user && pathname === "/profile";
  const [headerAnimating, setHeaderAnimating] = useState(false);
  const [headerReturning, setHeaderReturning] = useState(false);

  // Анимация правой группы шапки при входе на свою страницу и обратная при уходе.
  useEffect(() => {
    if (!isOwn) {
      // Ушли со своей страницы — проигрываем обратную анимацию.
      setHeaderAnimating(false);
      setHeaderReturning(true);

      const timer = setTimeout(() => {
        setHeaderReturning(false);
      }, 500);

      return () => clearTimeout(timer);
    }

    // Зашли на свою страницу — сбрасываем и проигрываем прямую анимацию.
    setHeaderReturning(false);
    setHeaderAnimating(false);

    const timer = setTimeout(() => {
      setHeaderAnimating(true);
    }, 50);

    return () => clearTimeout(timer);
  }, [isOwn]);

  const { data: pendingCount } = useQuery({
    queryKey: qk.pendingCount,
    queryFn: fetchPendingCount,
    enabled: !!user?.is_admin,
  });

  const { data: rejectedCount } = useQuery({
    queryKey: qk.rejectedCount,
    queryFn: fetchRejectedPostsCount,
    enabled: !!user,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  const { data: onlineUsers } = useQuery({
    queryKey: qk.online,
    queryFn: fetchOnlineUsers,
    refetchInterval: 30_000,
  });

  const rejected = rejectedCount?.count ?? 0;

  const navLink = (href: string, label: string) => (
    <Link
      href={href}
      className={cn(
        "rounded-md px-3 py-2 text-sm font-medium text-foreground/70 transition-colors hover:text-white",
        pathname === href && "bg-secondary text-foreground",
      )}
    >
      {label}
    </Link>
  );

  return (
    <header className="sticky top-0 z-50 flex h-[80px] w-full items-center justify-between border-b-4 border-[#272e3e] bg-card px-5 shadow-[0_22px_27px_rgba(0,0,0,0.5)]">
      <Link href="/" className="site-logo" aria-label="Связь.КФУ — главная страница">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/logo.svg" alt="Связь.КФУ" />
      </Link>

      {/* Навигация и профиль справа. */}
      <div
        className={`
          ml-auto flex items-center gap-2
          ${isOwn && !headerAnimating && !headerReturning ? "header-right-initial" : ""}
          ${isOwn && headerAnimating ? "header-right-animate" : ""}
          ${headerReturning ? "header-right-animate-back" : ""}
        `}
      >
        {user?.is_admin && (
          <Link
            href="/admin"
            className={cn(
              "relative rounded-md px-3 py-2 text-sm font-medium text-foreground/70 transition-colors hover:text-white",
              pathname === "/admin" && "bg-secondary text-foreground",
            )}
          >
            Модерация
            {pendingCount && pendingCount.count > 0 && (
              <span
                className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[#141722] text-[10px] font-bold"
                aria-label={`Постов на модерации: ${pendingCount.count}`}
              >
                {pendingCount.count}
              </span>
            )}
          </Link>
        )}

        {/* Зелёный счётчик онлайна (слева от луны). */}
        <span
          className="flex shrink-0 items-center gap-1.5 px-2 py-1 rounded-full bg-[#22c55e] text-[#141722] text-xs font-bold shadow-[0_0_12px_rgba(34,197,94,0.45)]"
          aria-label={`Сейчас на сайте: ${onlineUsers?.length ?? 0} человек`}
          title={`Сейчас на сайте: ${onlineUsers?.length ?? 0} человек`}
        >
          <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
          {onlineUsers?.length ?? 0}
        </span>

        <ThemeToggle />

        {!loading &&
          (user ? (
            <Link
              href="/profile"
              className={`ml-1 cursor-pointer relative rounded-full border-4 border-[#272e3e] bg-secondary outline-none transition-transform hover:scale-105 ${
                headerAnimating ? "header-avatar-fade" : headerReturning ? "header-avatar-fade-in" : ""
              }`}
              aria-label="Профиль"
            >
              <Avatar className={`h-[52px] w-[52px] ${headerAnimating ? "header-avatar-fade" : headerReturning ? "header-avatar-fade-in" : ""}`}>
                <AvatarImage
                  src={user.avatar_url || undefined}
                  alt={user.username}
                />
                <AvatarFallback className="avatar-inset bg-[#272e3e] text-lg text-foreground">
                  {user.username.slice(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              {rejected > 0 && (
                <span
                  className={cn(
                    "absolute -top-1 -right-1 flex items-center justify-center rounded-full bg-destructive text-white border-2 border-[#272e3e]",
                    rejected > 1 ? "h-6 w-6 text-[10px]" : "h-5 w-5",
                  )}
                  aria-label={`Отклонённых публикаций: ${rejected}`}
                  title={`Отклонённых публикаций: ${rejected}`}
                >
                  {rejected > 1 ? String(rejected) : ""}
                </span>
              )}
            </Link>
          ) : (
            <div className="ml-1 flex items-center gap-2">
              <Button
                asChild
                variant="secondary"
                className="border border-[#323b4f] bg-[#272e3e] text-foreground hover:bg-[#323b4f]"
              >
                <Link href="/login">Войти</Link>
              </Button>
              <Button asChild className="bg-[#ffffff] text-[#141722] hover:bg-[#f1f1f1]">
                <Link href="/register">Регистрация</Link>
              </Button>
            </div>
          ))}
      </div>
    </header>
  );
}
