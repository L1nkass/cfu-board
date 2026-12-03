import { PostGrid } from "@/components/post-grid";
import { AddPostButton } from "@/components/add-post-button";

export default function HomePage() {
  return (
    <main className="container">
      <AddPostButton animate />
      <PostGrid />
    </main>
  );
}
