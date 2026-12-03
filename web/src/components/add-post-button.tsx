"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";

/** Пунктирная кнопка «+» из исходного макета (add_button). */
export function AddPostButton({ animate }: { animate?: boolean } = { animate: false }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  const open = () => {
    if (loading) return;
    if (!user) { router.push("/login"); return; }
    if (!user.is_verified) { router.push("/profile"); return; }
    router.push("/new");
  };

  return (
    <button className={`add_button${animate ? " add_post_animate" : ""}`} type="button" onClick={open} aria-label="Добавить пост">
      <div className="add_button_inner"><span className="plus_icon">+</span></div>
    </button>
  );
}
