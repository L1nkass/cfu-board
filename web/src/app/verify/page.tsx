"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { SuccessResponse } from "@/lib/types";

function VerifyInner() {
  const token = useSearchParams().get("token");
  const started = useRef(false);
  const [state, setState] = useState<"checking" | "success" | "error">("checking");
  const [message, setMessage] = useState("Проверяем ссылку…");

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!token) {
      setState("error");
      setMessage("В ссылке отсутствует токен подтверждения.");
      return;
    }

    api<SuccessResponse>(`/verify?token=${encodeURIComponent(token)}`, { noRefresh: true })
      .then((result) => {
        setState("success");
        setMessage(result.message || "Email успешно подтверждён.");
      })
      .catch((err) => {
        setState("error");
        setMessage(err instanceof Error ? err.message : "Ссылка недействительна или устарела.");
      });
  }, [token]);

  return (
    <main className="simple-page">
      <h1>Подтверждение email</h1>
      {state === "checking" ? (
        <p className="loading">Проверяем ссылку…</p>
      ) : (
        <p className={state === "success" ? "form-success" : "form-error"}>{message}</p>
      )}
      {state !== "checking" && (
        <Link className="back-link" href={state === "success" ? "/new" : "/login"}>
          {state === "success" ? "Написать публикацию" : "Ко входу"}
        </Link>
      )}
    </main>
  );
}

export default function VerifyPage() {
  return (
    <Suspense fallback={<main className="simple-page loading">Загрузка…</main>}>
      <VerifyInner />
    </Suspense>
  );
}
