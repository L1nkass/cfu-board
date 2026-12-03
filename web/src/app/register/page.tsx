"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { SuccessResponse } from "@/lib/types";

export default function RegisterPage() {
  const { register } = useAuth();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError("");
    setSuccess("");

    if (username.length < 3 || username.length > 30) {
      setError("Имя пользователя должно содержать от 3 до 30 символов.");
      return;
    }
    if (!/^[A-Za-z0-9_-]+$/.test(username)) {
      setError("Имя пользователя может содержать только латиницу, цифры, «_» и «-».");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Введите корректный email.");
      return;
    }
    if (password.length < 8 || password.length > 72) {
      setError("Пароль должен содержать от 8 до 72 символов.");
      return;
    }
    if (password !== confirm) {
      setError("Пароли не совпадают.");
      return;
    }

    setSubmitting(true);
    try {
      await register(username, email.trim(), password);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось зарегистрироваться.");
    } finally {
      setSubmitting(false);
    }
  };

  const resend = async () => {
    if (resending) return;
    setResending(true);
    setSuccess("");
    setError("");
    try {
      await api<SuccessResponse>("/resend-verification", {
        method: "POST",
        json: { email: email.trim() },
        noRefresh: true,
      });
      setSuccess("Письмо с подтверждением отправлено повторно.");
    } catch {
      setError("Не удалось отправить письмо повторно. Попробуйте позже.");
    } finally {
      setResending(false);
    }
  };

  if (done) {
    return (
      <main className="simple-page">
        <h1>Проверьте почту</h1>
        <p className="form-success">Ссылка для подтверждения отправлена на <strong>{email}</strong>.</p>
        {success && <p className="form-success" role="status">{success}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="form-button" type="button" onClick={resend} disabled={resending}>
          {resending ? "Отправляем…" : "Отправить письмо ещё раз"}
        </button>
        <p><Link className="back-link" href="/login">Перейти ко входу</Link></p>
      </main>
    );
  }

  return (
    <main className="simple-page">
      <h1>Регистрация</h1>
      <form onSubmit={submit}>
        <label className="field">Имя пользователя
          <input name="username" value={username} onChange={(event) => setUsername(event.target.value)} minLength={3} maxLength={30} pattern="[A-Za-z0-9_-]+" required />
        </label>
        <label className="field">Email
          <input name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
        </label>
        <label className="field">Пароль
          <input name="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={72} autoComplete="new-password" required />
        </label>
        <label className="field">Подтвердите пароль
          <input name="confirm" type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} minLength={8} maxLength={72} autoComplete="new-password" required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="form-button" type="submit" disabled={submitting}>
          {submitting ? "Регистрируем…" : "Зарегистрироваться"}
        </button>
      </form>
      <p>Уже есть аккаунт? <Link className="back-link" href="/login">Войти</Link></p>
    </main>
  );
}
