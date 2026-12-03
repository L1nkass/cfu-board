"use client";

import { usePathname } from "next/navigation";

export function Doodles() {
  const pathname = usePathname();

  if (pathname === "/profile" || pathname.startsWith("/user/")) {
    return (
      <div className="account-doodles" aria-hidden="true">
        <img src="/images/web.png" className="doodle-web" alt="" />
        <img src="/images/cat.png" className="doodle-cat" alt="" />
      </div>
    );
  }

  return (
    <div className="doodles-layer" aria-hidden="true">
      <img src="/images/fish.png" className="doodle doodle-fish" alt="" />
      <img src="/images/hand.png" className="doodle doodle-hand" alt="" />
      <img src="/images/crown.png" className="doodle doodle-crown" alt="" />
      <img src="/images/diamond.png" className="doodle doodle-diamond" alt="" />
    </div>
  );
}
