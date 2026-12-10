"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { clearTokens } from "@/lib/api";
import { resetPasswordSchema, type ResetPasswordValues } from "@/lib/schemas";
import type { SuccessResponse } from "@/lib/types";

export function ResetPasswordForm({ initialToken }: { initialToken: string }) {
  const { resetPassword, user, loading } = useAuth();
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  // Страница сброса пароля предназначена для неавторизованных пользователей.
  // Если в браузере уже есть активная сессия (токены в localStorage),
  // отправляем пользователя на главную — сбрасывать чужой/свой пароль по ссылке
  // из письма, будучи залогиненным, не должно быть возможно.
  useEffect(() => {
    if (!loading && user) {
      toast.info(
        "Вы уже вошли в аккаунт. Сменить пароль можно в настройках профиля.",
      );
      router.push("/");
    }
  }, [user, loading, router]);

  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirm: "" },
  });

  const onSubmit = async (values: ResetPasswordValues) => {
    setServerError(null);
    if (!initialToken) {
      setServerError("В ссылке нет токена восстановления");
      return;
    }
    try {
      await resetPassword(initialToken, values.password);
      // Удаляем старые токены, чтобы после сброса не осталась активная сессия
      // другого (или старого) аккаунта — вход возможен только с новым паролем.
      clearTokens();
      setSubmitted(true);
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : "Не удалось сбросить пароль",
      );
    }
  };

  if (submitted) {
    return (
      <main className="container relative z-10 mx-auto mt-12 mb-16 flex max-w-md justify-center px-5">
        <Card className="w-full bg-card shadow-[0_22px_27px_rgba(0,0,0,0.5)]">
          <CardHeader>
            <CardTitle className="text-2xl">Пароль изменён</CardTitle>
            <CardDescription>
              Новый пароль установлен. Теперь вы можете войти на сайт.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-4">
            <Button
              asChild
              className="bg-[#ffffff] text-[#141722] hover:bg-[#f1f1f1]"
            >
              <Link href="/login">Ко входу</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="container relative z-10 mx-auto mt-12 mb-16 flex max-w-md justify-center px-5">
      <Card className="w-full bg-card shadow-[0_22px_27px_rgba(0,0,0,0.5)]">
        <CardHeader>
          <CardTitle className="text-2xl">Новый пароль</CardTitle>
          <CardDescription>
            Придумайте надёжный пароль (от 8 символов).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit(onSubmit)}
              className="flex flex-col gap-4"
            >
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Новый пароль</FormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        placeholder="Минимум 8 символов"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="confirm"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Повторите новый пароль</FormLabel>
                    <FormControl>
                      <Input type="password" placeholder="Ещё раз" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {serverError && (
                <Alert variant="destructive">
                  <AlertDescription>{serverError}</AlertDescription>
                </Alert>
              )}

              <Button
                type="submit"
                disabled={form.formState.isSubmitting}
                className="mt-1 bg-[#ffffff] text-[#141722] hover:bg-[#f1f1f1]"
              >
                {form.formState.isSubmitting ? "Сбрасываем…" : "Сбросить пароль"}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
    </main>
  );
}
