"use client";

import { useState } from "react";

export function VersionCover({ src, className, eager }: { src?: string; className?: string; eager?: boolean }) {
  const [failed, setFailed] = useState<string>();
  if (!src || failed === src) return <span className={className} role="img" aria-label="暂无游戏截图" />;
  return <img className={className} src={src} alt="" loading={eager ? "eager" : "lazy"}
    referrerPolicy="no-referrer" onError={() => setFailed(src)} />;
}
