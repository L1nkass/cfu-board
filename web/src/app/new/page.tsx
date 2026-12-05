"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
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
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  IMAGE_TYPES,
  MAX_FILE_SIZE,
  VIDEO_TYPES,
  postSchema,
  type PostValues,
} from "@/lib/schemas";
import type { CreatePostResponse } from "@/lib/types";
import { useUploads } from "@/lib/uploads";

export default function NewPostPage() {
  const { user, loading } = useAuth();
  const { start } = useUploads();
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [image, setImage] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);

  const form = useForm<PostValues>({
    resolver: zodResolver(postSchema),
    defaultValues: { title: "", content: "" },
  });

  // Гостям и неверифицированным — сюда нельзя.
  useEffect(() => {
    if (loading) return;
    if (!user) {
      toast.info("Войдите, чтобы публиковать");
      router.replace("/login");
    } else if (!user.is_verified) {
      toast.warning("Подтвердите email, чтобы публиковать посты");
      router.replace("/profile");
    }
  }, [loading, user, router]);

  const pickFile = (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: "image" | "video",
  ) => {
    const file = e.target.files?.[0] ?? null;
    const allowed =
      kind === "image" ? IMAGE_TYPES : VIDEO_TYPES;
    if (file && !allowed.includes(file.type)) {
      toast.error(
        kind === "image"
          ? "Изображение должно быть JPG, PNG или WEBP"
          : "Видео должно быть MP4, MOV или AVI",
      );
      e.target.value = "";
      return;
    }
    if (file && file.size > MAX_FILE_SIZE) {
      toast.error("Размер файла не должен превышать 25 МБ");
      e.target.value = "";
      return;
    }
    kind === "image" ? setImage(file) : setVideo(file);
  };

  const onSubmit = async (values: PostValues) => {
    setServerError(null);
    const files = [image, video].filter((file): file is File => file !== null);
    try {
      // 1. Мгновенно создаём пост (без файлов) — ответ приходит сразу.
      const created = await api<CreatePostResponse>("/posts", {
        method: "POST",
        json: {
          title: values.title,
          content: values.content,
          has_media: files.length > 0,
        },
      });

      // 2. Медиа уходит в фоне через глобальный менеджер загрузок: можно
      // сразу уходить со страницы, прогресс виден в плавающем виджете.
      if (files.length > 0) {
        start(created.post_id, files);
        toast.success("Публикация создана — медиа загружается в фоне");
      } else {
        toast.success("Публикация отправлена на модерацию");
      }

      router.push("/profile");
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : "Не удалось создать пост",
      );
    }
  };

  return (
    <main className="container relative z-10 mx-auto mt-10 mb-16 flex max-w-2xl justify-center px-5">
      <Card className="w-full bg-card shadow-[0_22px_27px_rgba(0,0,0,0.5)]">
        <CardHeader>
          <CardTitle className="text-2xl">Новая публикация</CardTitle>
          <CardDescription>
            Пост появится в ленте после проверки модератором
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
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Заголовок</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Продам велосипед"
                        maxLength={255}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="content"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Текст</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Расскажите подробнее…"
                        rows={5}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <FormItem>
                  <FormLabel>Изображение (необязательно)</FormLabel>
                  <Input
                    type="file"
                    accept={IMAGE_TYPES.join(",")}
                    onChange={(e) => pickFile(e, "image")}
                  />
                  <FormDescription>JPG, PNG или WEBP (до 25 МБ)</FormDescription>
                </FormItem>
                <FormItem>
                  <FormLabel>Видео (необязательно)</FormLabel>
                  <Input
                    type="file"
                    accept={VIDEO_TYPES.join(",")}
                    onChange={(e) => pickFile(e, "video")}
                  />
                  <FormDescription>MP4, MOV или AVI (до 25 МБ)</FormDescription>
                </FormItem>
              </div>

              {serverError && (
                <Alert variant="destructive">
                  <AlertDescription>{serverError}</AlertDescription>
                </Alert>
              )}

              <div className="flex gap-3">
                <Button
                  type="submit"
                  disabled={form.formState.isSubmitting}
                  className="bg-[#ffe066] text-[#141722] hover:bg-[#ffd43b]"
                >
                  {form.formState.isSubmitting && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Отправить на модерацию
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => router.back()}
                  className="border border-[#323b4f] bg-[#272e3e]"
                >
                  Отмена
                </Button>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </main>
  );
}
