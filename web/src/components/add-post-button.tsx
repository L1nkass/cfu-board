"use client";

import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

/** Пунктирная кнопка «+» из исходного макета (add_button). */
export function AddPostButton() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAnimating(true);
    }, 50);

    return () => clearTimeout(timer);
  }, []);

  const onClick = () => {
    if (loading) return;
    if (!user) {
      toast.info("Войдите, чтобы публиковать посты");
      router.push("/login");
      return;
    }
    if (!user.is_verified) {
      toast.warning("Подтвердите email, чтобы публиковать");
      router.push("/profile");
      return;
    }
    router.push("/new");
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-[50px] w-full cursor-pointer rounded-xl bg-card p-1.5 shadow-[0_22px_27px_rgba(0,0,0,0.5)] transition-transform hover:-translate-y-0.5 ${
        animating
          ? "add-post-button-animate"
          : "add-post-button-initial"
      }`}
    >
      <span className="flex h-full w-full items-center justify-center rounded-lg border-[3px] border-dashed border-[#323b4f]">
        <Plus className="h-6 w-6 text-[#323b4f]" strokeWidth={3} />
      </span>
    </button>
  );
}
