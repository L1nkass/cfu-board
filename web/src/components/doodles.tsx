"use client";

import { usePathname } from "next/navigation";

// Декоративные «каракули» по углам — слой из исходного макета (doodles-layer).
export function Doodles() {
  const pathname = usePathname();
  const isOwnAccount = pathname === "/profile";
  const isOtherAccount = pathname.startsWith("/user/");

  if (isOwnAccount) {
    return (
      <div aria-hidden className="account-doodles">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/Паутина.png" alt="" className="doodle-web" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/Кот.png" alt="" className="doodle-cat" />
      </div>
    );
  }

  if (isOtherAccount) {
    return (
      <div aria-hidden className="account-doodles-other">
        {/* Искра слева вверху (по референсу) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/doodle-spark.png" alt="" className="doodle-other-spark-left" />
        {/* Искра справа внизу (по референсу) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/doodle-spark.png" alt="" className="doodle-other-spark-right" />
        {/* Животное слева внизу (по референсу) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/doodle-creature.png" alt="" className="doodle-other-creature" />
      </div>
    );
  }

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0 mx-auto h-screen w-full max-w-[1400px] overflow-hidden"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/рыба.png" alt="" className="doodle absolute top-0 left-0" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/рука.png" alt="" className="doodle absolute right-0 bottom-0" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/корона.png" alt="" className="doodle absolute bottom-0 left-0" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/алмаз.png" alt="" className="doodle absolute top-0 right-0" />
    </div>
  );
}
