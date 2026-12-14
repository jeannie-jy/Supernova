"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { GamePlayer } from "./player";

const mobileQuery = "(max-width: 640px), (hover: none) and (pointer: coarse)";

function subscribe(changed: () => void) {
  const query = window.matchMedia(mobileQuery);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

export function PublicPlayer({ gameId, runtimeOrigin }: { gameId: string; runtimeOrigin: string }) {
  const mobile = useSyncExternalStore(subscribe, () => window.matchMedia(mobileQuery).matches, () => null);
  if (mobile === null) return null;
  if (mobile) return <section aria-label="设备提示">
    <p>请在桌面浏览器打开此游戏，并使用键盘游玩。</p>
    <Link href="/">返回首页</Link>
  </section>;
  return <GamePlayer gameId={gameId} runtimeOrigin={runtimeOrigin} />;
}
