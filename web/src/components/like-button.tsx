"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { likePost, qk } from "@/lib/queries";
import type { Post } from "@/lib/types";
import type { InfiniteData } from "@tanstack/react-query";

export function LikeButton({
  postId,
  likesCount,
  liked,
  viewsCount = 0,
}: {
  postId: number;
  likesCount: number;
  liked: boolean;
  viewsCount?: number;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [state, setState] = useState({ count: likesCount, liked, views: viewsCount });
  useEffect(() => setState({ count: likesCount, liked, views: viewsCount }), [likesCount, liked, viewsCount]);

  const updatePost = (post: Post, likes: number, isLiked: boolean, views: number): Post =>
    post.id === postId
      ? { ...post, likes_count: likes, liked_by_me: isLiked, views_count: views }
      : post;

  const mutation = useMutation({
    mutationFn: (next: boolean) => likePost(postId, next),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: qk.feed });
      await queryClient.cancelQueries({ queryKey: qk.post(postId) });
      return { previous: { ...state } };
    },
    onSuccess: (data, next) => {
      setState({ count: data.likes_count, liked: next, views: data.views_count });

      queryClient.setQueryData<InfiniteData<Post[]>>(qk.feed, (old) => {
        if (!old) return old;
        return { ...old, pages: old.pages.map((page) => page.map((post) => updatePost(post, data.likes_count, next, data.views_count))) };
      });

      queryClient.setQueryData<Post>(qk.post(postId), (old) =>
        old ? updatePost(old, data.likes_count, next, data.views_count) : old
      );

      queryClient.setQueriesData<Post[]>({ queryKey: ["userPosts"] }, (old) =>
        old?.map((post) => updatePost(post, data.likes_count, next, data.views_count))
      );
      void queryClient.invalidateQueries({ queryKey: qk.feed });
    },
    onError: (_error, _next, context) => {
      if (context?.previous) {
        setState(context.previous);
      } else {
        setState({ count: likesCount, liked, views: viewsCount });
      }
    },
  });

  const toggle = () => {
    if (loading) return;
    if (!user) {
      router.push("/login");
      return;
    }
    if (mutation.isPending) return;
    const next = !state.liked;
    setState((current) => ({
      count: Math.max(0, current.count + (next ? 1 : -1)),
      liked: next,
      views: current.views,
    }));
    mutation.mutate(next);
  };

  return (
    <button
      type="button"
      className={`post-like-button${state.liked ? " liked" : ""}`}
      onClick={toggle}
      disabled={mutation.isPending}
      aria-busy={mutation.isPending}
      aria-pressed={state.liked}
      aria-label={state.liked ? "Убрать лайк" : "Поставить лайк"}
    >
      <img src="/images/like.svg" alt="" aria-hidden="true" />
      <span>{state.count}</span>
    </button>
  );
}
