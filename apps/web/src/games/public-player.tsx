"use client";

import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { GamePlayer } from "./player";
import styles from "./player.module.css";

const mobileQuery = "(max-width: 640px), (hover: none) and (pointer: coarse)";

function subscribe(changed: () => void) {
  const query = window.matchMedia(mobileQuery);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

export function PublicPlayer({ gameId, runtimeOrigin, instructions, cover, options }: {
  gameId: string; runtimeOrigin: string; instructions?: string; cover: ReactNode; options: ReactNode;
}) {
  const mobile = useSyncExternalStore(subscribe, () => window.matchMedia(mobileQuery).matches, () => null);
  if (mobile === null) return null;
  if (mobile) return (
    <div className={`stack ${styles.mobile}`}>
      {cover}
      <section className="panel panel-soft stack" aria-label="设备提示">
        <h2>请在电脑上游玩</h2>
        <p>这款游戏需要键盘操作。请在电脑浏览器中打开当前链接。</p>
        <Link className="btn" href={`/games/${gameId}`}>返回游戏详情</Link>
        {options}
      </section>
    </div>
  );
  return <GamePlayer gameId={gameId} runtimeOrigin={runtimeOrigin} instructions={instructions} options={options} />;
}
