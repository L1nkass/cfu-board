"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useAuth } from "@/lib/auth";

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [loginValue, setLoginValue] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError("");
    if (!loginValue.trim()) {
      setError("Введите логин или email.");
      return;
    }
    if (!password) {
      setError("Введите пароль.");
      return;
    }
    setSubmitting(true);
    try {
      await login(loginValue.trim(), password);
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось войти");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="simple-page">
      <h1>Вход</h1>
      <form onSubmit={submit}>
        <label className="field">
          Логин или email
          <input
            name="login"
            value={loginValue}
            onChange={(event) => setLoginValue(event.target.value)}
            autoComplete="username"
            required
          />
        </label>
        <label className="field">
          Пароль
          <input
            name="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="form-button" type="submit" disabled={submitting}>
          {submitting ? "Входим…" : "Войти"}
        </button>
      </form>
      <p>
        Нет аккаунта?{" "}
        <Link className="back-link" href="/register">Регистрация</Link>
      </p>
    </main>
  );
}
