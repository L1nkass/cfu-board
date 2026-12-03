"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { fetchFeed, PAGE_SIZE, qk } from "@/lib/queries";
import { PostCard } from "./post-card";

export function PostGrid() {
  const query = useInfiniteQuery({
    queryKey: qk.feed,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchFeed(pageParam),
    getNextPageParam: (lastPage, pages) =>
      lastPage.length === PAGE_SIZE
        ? pages.reduce((total, page) => total + page.length, 0)
        : undefined,
  });

  if (query.isLoading) {
    return (
      <section className="post" aria-label="Загрузка публикаций" aria-busy="true">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="post-card post-card-skeleton" key={index} />
        ))}
      </section>
    );
  }
  if (query.isError) {
    return <div className="empty">Не удалось загрузить ленту. Попробуйте обновить страницу.</div>;
  }

  const posts = query.data?.pages.flat() ?? [];
  if (!posts.length) {
    return (
      <div className="empty">
        <div>
          <p>Здесь пока нет публикаций.</p>
        </div>
      </div>
    );
  }

  return (
    <section>
      <div className="post">
        {posts.map((post) => <PostCard key={post.id} post={post} />)}
      </div>
      {query.hasNextPage && (
        <button
          className="add_button next-page-button"
          type="button"
          onClick={() => query.fetchNextPage()}
          disabled={query.isFetchingNextPage}
        >
          <span className="add_button_inner">
            <span className="plus_icon">{query.isFetchingNextPage ? "…" : "Показать ещё"}</span>
          </span>
        </button>
      )}
    </section>
  );
}
