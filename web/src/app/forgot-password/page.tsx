"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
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
import { forgotPasswordSchema, type ForgotPasswordValues } from "@/lib/schemas";
import type { SuccessResponse } from "@/lib/types";

export default function ForgotPasswordPage() {
  const { forgotPassword } = useAuth();
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = async (values: ForgotPasswordValues) => {
    setServerError(null);
    try {
      await forgotPassword(values.email);
      toast.success(
        "Если аккаунт с таким email существует, письмо со ссылкой для восстановления пароля отправлено",
      );
      router.push("/login");
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : "Не удалось отправить письмо",
      );
    }
  };

  return (
    <main className="container relative z-10 mx-auto mt-12 mb-16 flex max-w-md justify-center px-5">
      <Card className="w-full bg-card shadow-[0_22px_27px_rgba(0,0,0,0.5)]">
        <CardHeader>
          <CardTitle className="text-2xl">Восстановление пароля</CardTitle>
          <CardDescription>
            Укажите email, на который пришла ссылка для подтверждения при
            регистрации.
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
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder="ivan@example.com"
                        {...field}
                      />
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
                {form.formState.isSubmitting ? "Отправляем…" : "Отправить ссылку"}
              </Button>

              <p className="text-center text-sm text-muted-foreground">
                Уже вспомнили пароль?{" "}
                <Link href="/login" className="text-[#ffe066] hover:underline">
                  Войти
                </Link>
              </p>
            </form>
          </Form>
        </CardContent>
      </Card>
    </main>
  );
}
