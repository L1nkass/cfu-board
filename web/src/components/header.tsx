"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, ShieldCheck, User as UserIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";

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
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/images/night.svg"
          alt=""
          aria-hidden
          className="h-[42px] w-[42px] opacity-80 brightness-0 invert transition-all duration-[400ms] [transition-timing-function:cubic-bezier(0.25,1,0.5,1)] group-hover:scale-[1.12] group-hover:opacity-100 group-hover:brightness-0 group-hover:invert-[0.95] group-hover:sepia group-hover:saturate-[8] group-hover:hue-rotate-[350deg] group-hover:drop-shadow-[0_0_10px_rgba(255,224,102,0.85)]"
        />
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
  const { user, loading, logout } = useAuth();
  const router = useRouter();

  const handleLogout = async () => {
    await logout();
    router.push("/");
  };

  return (
    <header className="sticky top-0 z-50 flex h-[80px] w-full items-center justify-between border-b-4 border-[#272e3e] bg-card px-5 shadow-[0_22px_27px_rgba(0,0,0,0.5)]">
      {/* Луна слева, как в исходном макете. */}
      <div className="flex items-center" />

      <Link href="/" className="site-logo" aria-label="Связь.КФУ — главная страница">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/logo.svg" alt="Связь.КФУ" />
      </Link>

      {/* Навигация и профиль справа. */}
      <div className="flex items-center gap-3">
        <ThemeToggle />
        {!loading &&
          (user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Профиль"
                  className="ml-1 cursor-pointer rounded-full border-4 border-[#272e3e] bg-secondary outline-none transition-transform hover:scale-105"
                >
                  <img
                    src="/images/user.svg"
                    alt="Профиль"
                    className="h-[52px] w-[52px] rounded-full bg-secondary p-[8px] brightness-0 invert"
                  />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>
                  <div className="flex flex-col">
                    <span>{user.username}</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      {user.email}
                    </span>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.push("/profile")}>
                  <UserIcon /> Мой профиль
                </DropdownMenuItem>
                {user.is_admin && (
                  <DropdownMenuItem onClick={() => router.push("/admin")}>
                    <ShieldCheck /> Модерация
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout}>
                  <LogOut /> Выйти
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null)}
      </div>
    </header>
  );
}
