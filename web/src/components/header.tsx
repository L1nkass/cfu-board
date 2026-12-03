"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";

type Theme = "dark" | "light";

export function SiteHeader() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    const saved = localStorage.getItem("cfu_theme") as Theme | null;
    const next = saved === "light" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    document.documentElement.classList.toggle("dark", next === "dark");
    document.documentElement.classList.toggle("light", next === "light");
  }, []);

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem("cfu_theme", next);
    document.documentElement.dataset.theme = next;
    document.documentElement.classList.toggle("dark", next === "dark");
    document.documentElement.classList.toggle("light", next === "light");
  };

  const handleLogout = async () => {
    await logout();
    router.push("/");
  };

  return (
    <header className="header">
      <Link
        href="/"
        className="header_logo"
        aria-label="Связь.КФУ — главная страница"
      >
        <img src="/images/logo.svg" alt="Связь.КФУ" />
      </Link>

      <nav className="header_actions" aria-label="Навигация">
        <button
          className="theme_icon"
          type="button"
          onClick={toggleTheme}
          aria-label="Сменить тему"
        >
          <svg viewBox="0 0 1534.87 1814.73" aria-hidden="true">
            <path d="m150.56,516.7c15.97,100.09,73.34,186.29,153.88,240.68-79.78,55.49-135.96,142.47-150.56,242.78-15.97-100.09-73.34-186.29-153.88-240.68,79.78-55.49,135.96-142.47,150.56-242.78Z" />
            <path d="m1374.37,836.63c0,400.56-324.72,725.28-725.28,725.28-261.55,0-490.78-138.45-618.36-346.12,92.8,76.34,211.59,122.09,341.13,122.09,296.94,0,537.66-240.71,537.66-537.66S668.8,262.57,371.86,262.57c-79.08,0-154.19,17.08-221.78,47.72,129.99-123.27,305.68-198.93,499.01-198.93,400.56,0,725.28,324.72,725.28,725.28Z" />
          </svg>
        </button>

        {!loading &&
          (user ? (
            <>
              {user.is_admin && (
                <Link className="header_link header_secondary" href="/admin">
                  <span>Модерация</span>
                </Link>
              )}
              <Link className="header_link header_secondary" href="/new">
                <span>Написать</span>
              </Link>
              <button
                className="header_link header_secondary"
                type="button"
                onClick={handleLogout}
              >
                <span>Выйти</span>
              </button>
              <Link
                className="profile"
                href="/profile"
                aria-label="Профиль"
              >
                {user.avatar_url ? (
                  <img src={user.avatar_url} alt="" />
                ) : (
                  <span className="profile-fallback">
                    {user.username[0]?.toUpperCase()}
                  </span>
                )}
              </Link>
            </>
          ) : (
            <Link
              className="profile profile_guest"
              href="/login"
              aria-label="Войти"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21c.7-4.2 3.3-6.3 8-6.3s7.3 2.1 8 6.3" />
              </svg>
            </Link>
          ))}
      </nav>
    </header>
  );
}
