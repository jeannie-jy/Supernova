"use client";

import { useEffect, useRef, useState } from "react";
import { manifestSchema } from "@supernova/shared";
import { z } from "zod";

const accessSchema = z.object({
  gameId: z.string(),
  versionId: z.string(),
  protocolVersion: z.literal(1),
  manifestUrl: z.url(),
  manifestSha256: z.string().regex(/^[0-9a-f]{64}$/),
  ticket: z.string(),
});
const resourcesSchema = z.object({
  resources: z.array(z.object({ path: z.string(), url: z.url() })),
});
const eventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready"), nonce: z.string() }),
  z.object({ type: z.literal("score"), nonce: z.string(), score: z.int().nonnegative() }),
  z.object({ type: z.literal("end"), nonce: z.string(), result: z.enum(["won", "lost"]) }),
  z.object({ type: z.literal("error"), nonce: z.string() }),
]);

export function GamePlayer({
  gameId, versionId, runtimeOrigin,
}: {
  gameId: string; versionId?: string; runtimeOrigin: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const channel = useRef<MessagePort | undefined>(undefined);
  const [status, setStatus] = useState("正在加载游戏…");
  const [score, setScore] = useState<number>();

  useEffect(() => () => channel.current?.close(), []);
  const runner = new URL("/runner.html", runtimeOrigin);

  async function load() {
    channel.current?.close();
    setScore(undefined);
    setStatus("正在加载游戏…");
    try {
      const gamePath = `/api/games/${encodeURIComponent(gameId)}`;
      const accessPath = versionId
        ? `${gamePath}/versions/${encodeURIComponent(versionId)}/preview`
        : `${gamePath}/play`;
      const response = await fetch(accessPath, { cache: "no-store" });
      if (!response.ok) throw new Error("Game unavailable.");
      const access = accessSchema.parse(await response.json());
      const manifestResponse = await fetch(access.manifestUrl, { credentials: "omit" });
      if (!manifestResponse.ok) throw new Error("Manifest download failed.");
      const bytes = await manifestResponse.arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const hex = Array.from(digest, (value) => value.toString(16).padStart(2, "0")).join("");
      if (hex !== access.manifestSha256) throw new Error("Manifest integrity check failed.");

      const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
      if (manifest.gameId !== gameId || manifest.gameId !== access.gameId ||
          manifest.versionId !== access.versionId || (versionId && manifest.versionId !== versionId)) {
        throw new Error("Manifest version does not match the authorization.");
      }
      const signed = await fetch("/api/runtime/resources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticket: access.ticket,
          paths: [manifest.entry.path, ...manifest.assets.map((asset) => asset.path)],
        }),
      });
      if (!signed.ok) throw new Error("Resource authorization failed.");

      const resources = resourcesSchema.parse(await signed.json());
      const urls = new Map(resources.resources.map((item) => [item.path, item.url]));
      const entry = urls.get(manifest.entry.path);
      if (!entry) throw new Error("Game entry unavailable.");
      const assets = manifest.assets.filter((asset) => asset.mediaType.startsWith("image/"))
        .map((asset) => ({ id: asset.id, url: urls.get(asset.path) }));
      if (assets.some((asset) => !asset.url)) throw new Error("Game asset unavailable.");

      const target = frame.current?.contentWindow;
      if (!target) throw new Error("Game frame unavailable.");
      const handshake = new MessageChannel();
      channel.current = handshake.port1;
      const nonce = crypto.randomUUID();
      handshake.port1.onmessage = (event) => {
        const parsed = eventSchema.safeParse(event.data);
        if (!parsed.success || parsed.data.nonce !== nonce || channel.current !== handshake.port1) return;
        const message = parsed.data;
        if (message.type === "ready") setStatus("游戏已就绪");
        else if (message.type === "score") setScore(message.score);
        else if (message.type === "end") setStatus(message.result === "won" ? "胜利" : "游戏结束");
        else setStatus("游戏加载失败");
      };
      target.postMessage({
        type: "start", nonce, entry, assets,
        sha256: manifest.entry.sha256,
        parentOrigin: window.location.origin,
      }, "*", [handshake.port2]);
    } catch {
      setStatus("游戏加载失败");
    }
  }

  return (
    <section aria-label="游戏播放器">
      <p role="status">{status}</p>
      {score !== undefined && <p>分数 {score}</p>}
      <iframe
        ref={frame}
        title="Supernova 游戏"
        src={runner.href}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        onLoad={load}
        width="100%"
        height="520"
      />
    </section>
  );
}
