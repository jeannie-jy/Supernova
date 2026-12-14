"use client";

import { useState } from "react";

export function VersionCover({ src, className }: { src?: string; className?: string }) {
  const [failed, setFailed] = useState<string>();
  const image = src && failed !== src ? src : "/design/orbit.webp";
  return <img className={className} src={image} alt="" loading="lazy" referrerPolicy="no-referrer"
    onError={() => setFailed(src)} />;
}
