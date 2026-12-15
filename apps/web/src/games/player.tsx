"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { generationProtocolSchema, manifestSchema } from "@supernova/shared";
import { z } from "zod";
import styles from "./player.module.css";

const accessSchema = z.object({
  gameId: z.string(),
  versionId: z.string(),
  protocolVersion: generationProtocolSchema,
  manifestUrl: z.url(),
  manifestSha256: z.string().regex(/^[0-9a-f]{64}$/),
  ticket: z.string(),
  playSession: z.uuid().optional(),
});
const resourcesSchema = z.object({
  resources: z.array(z.object({ path: z.string(), url: z.url() })),
});
const eventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready"), nonce: z.string() }),
  z.object({ type: z.literal("score"), nonce: z.string(), score: z.int().nonnegative() }),
  z.object({ type: z.literal("end"), nonce: z.string(), result: z.enum(["won", "lost"]) }),
  z.object({
    type: z.literal("error"),
    nonce: z.string(),
    reason: z.enum(["load", "asset", "expired"]).optional(),
  }),
]);

const messages = {
  loading: "正在加载游戏…",
  ready: "游戏已就绪",
  won: "胜利",
  lost: "游戏结束",
  unavailable: "游戏暂不可用",
  expired: "游戏资源授权已过期",
  asset: "必需的游戏素材无法加载",
  load: "游戏加载失败",
};
type Status = keyof typeof messages;

export function GamePlayer({
  gameId, versionId, runtimeOrigin, instructions, options,
}: {
  gameId: string; versionId?: string; runtimeOrigin: string; instructions?: string; options?: ReactNode;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const channel = useRef<MessagePort | undefined>(undefined);
  const loading = useRef<AbortController | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const playSession = useRef<string | null>(null);
  const loadedSession = useRef(false);
  const [status, setStatus] = useState<Status>("loading");
  const [score, setScore] = useState<number>();
  const [run, setRun] = useState(0);
  const [mounted, setMounted] = useState(false);

  function stopLoading() {
    loading.current?.abort();
    channel.current?.close();
    clearTimeout(timer.current);
  }

  useEffect(() => {
    setMounted(true);
    return () => {
      loading.current?.abort();
      channel.current?.close();
      clearTimeout(timer.current);
    };
  }, []);
  const runner = new URL("/runner.html", runtimeOrigin);
  const sessionKey = `supernova-play:${gameId}`;

  async function load() {
    stopLoading();
    const request = new AbortController();
    loading.current = request;
    const { signal } = request;
    const gamePath = `/api/games/${encodeURIComponent(gameId)}`;
    let ticket: string | undefined;
    let stage: "manifest" | "resources" | "runtime" = "manifest";
    let reported = false;
    function report(failure?: Status) {
      if (versionId || !ticket || reported) return;
      reported = true;
      void fetch(`${gamePath}/play`, {
        method: "POST", keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket, failure, stage: failure ? stage : undefined }),
      }).catch(() => undefined);
    }
    timer.current = setTimeout(() => fail("load"), 15_000);
    function fail(next: Status) {
      if (signal.aborted) return;
      report(next);
      stopLoading();
      setStatus(next);
    }
    setScore(undefined);
    setStatus("loading");
    try {
      if (!versionId && !loadedSession.current) {
        loadedSession.current = true;
        try { playSession.current = sessionStorage.getItem(sessionKey); } catch {}
      }
      const sessionQuery = playSession.current ? "?" + new URLSearchParams({ session: playSession.current }) : "";
      const accessPath = versionId
        ? `${gamePath}/versions/${encodeURIComponent(versionId)}/preview`
        : `${gamePath}/play${sessionQuery}`;
      const response = await fetch(accessPath, { cache: "no-store", signal });
      if (response.status === 404) return fail("unavailable");
      if (!response.ok) throw new Error("Game unavailable.");
      const access = accessSchema.parse(await response.json());
      ticket = access.ticket;
      if (!versionId && access.playSession && !signal.aborted) {
        playSession.current = access.playSession;
        try { sessionStorage.setItem(sessionKey, access.playSession); } catch {}
      }
      const manifestResponse = await fetch(access.manifestUrl, { credentials: "omit", signal });
      if ([401, 403].includes(manifestResponse.status)) return fail("expired");
      if (!manifestResponse.ok) throw new Error("Manifest download failed.");
      const bytes = await manifestResponse.arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const hex = Array.from(digest, (value) => value.toString(16).padStart(2, "0")).join("");
      if (hex !== access.manifestSha256) throw new Error("Manifest integrity check failed.");

      const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
      if (manifest.gameId !== gameId || manifest.gameId !== access.gameId ||
          manifest.versionId !== access.versionId || manifest.runtime.protocolVersion !== access.protocolVersion ||
          (versionId && manifest.versionId !== versionId)) {
        throw new Error("Manifest version does not match the authorization.");
      }
      stage = "resources";
      const signed = await fetch("/api/runtime/resources", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticket: access.ticket,
          paths: [manifest.entry.path, ...manifest.assets.map((asset) => asset.path)],
        }),
      });
      if (signed.status === 403) {
        const latest = await fetch(accessPath, { cache: "no-store", signal });
        if (latest.status === 404) return fail("unavailable");
        if (latest.ok) return fail("expired");
      }
      if (!signed.ok) throw new Error("Resource authorization failed.");

      const resources = resourcesSchema.parse(await signed.json());
      const urls = new Map(resources.resources.map((item) => [item.path, item.url]));
      const entry = urls.get(manifest.entry.path);
      if (!entry) throw new Error("Game entry unavailable.");
      const assets = manifest.assets.filter((asset) => manifest.runtime.protocolVersion === 2 || asset.mediaType.startsWith("image/"))
        .map((asset) => ({ id: asset.id, url: urls.get(asset.path), required: asset.required, sha256: asset.sha256, bytes: asset.bytes }));
      if (assets.some((asset) => asset.required && !asset.url)) return fail("asset");

      const target = frame.current?.contentWindow;
      stage = "runtime";
      if (!target) throw new Error("Game frame unavailable.");
      if (signal.aborted) return;
      const handshake = new MessageChannel();
      channel.current = handshake.port1;
      const nonce = crypto.randomUUID();
      handshake.port1.onmessage = (event) => {
        const parsed = eventSchema.safeParse(event.data);
        if (!parsed.success || parsed.data.nonce !== nonce || channel.current !== handshake.port1) return;
        const message = parsed.data;
        if (message.type === "ready") {
          clearTimeout(timer.current);
          setStatus("ready");
          report();
        }
        else if (message.type === "score") setScore(message.score);
        else if (message.type === "end") setStatus(message.result);
        else fail(message.reason ?? "load");
      };
      target.postMessage({
        type: "start", nonce, entry, assets: assets.filter((asset) => asset.url), protocolVersion: access.protocolVersion,
        sha256: manifest.entry.sha256,
        parentOrigin: window.location.origin,
      }, "*", [handshake.port2]);
    } catch {
      fail("load");
    }
  }

  function restart() {
    stopLoading();
    if (!versionId && (status === "ready" || status === "won" || status === "lost")) {
      playSession.current = null;
      try { sessionStorage.removeItem(sessionKey); } catch {}
    }
    setScore(undefined);
    setStatus("loading");
    setRun((previous) => previous + 1);
  }

  const failed = status === "load" || status === "asset" || status === "expired" || status === "unavailable";
  const ended = status === "won" || status === "lost";

  return (
    <section aria-label="游戏播放器" className={styles.layout}>
      <div className={styles.viewport}>
        {mounted && <iframe key={run} ref={frame} title="Supernova 游戏" src={runner.href}
          sandbox="allow-scripts" referrerPolicy="no-referrer" hidden={failed} onLoad={load} />}
        <div className={status === "ready" ? "sr-only" : styles.overlay}>
          <div className={styles.overlayContent}>
            <p role="status">{messages[status]}</p>
            {failed && status !== "unavailable" && <button className="btn-primary" type="button" onClick={restart}>重试</button>}
            {failed && <Link href="/" className="btn">返回首页</Link>}
          </div>
        </div>
        {score !== undefined && <span className={styles.score}>分数 {score}</span>}
      </div>
      <aside className="stack" aria-label="游玩说明和选项">
        <div className="panel stack">
          <h2>键盘操作</h2>
          <p className={styles.instructions}>{instructions || "使用键盘操作，具体按键请查看游戏内提示。"}</p>
        </div>
        <div className="panel panel-soft stack">
          <h2>{versionId ? "版本操作" : "游玩选项"}</h2>
          <button type="button" disabled={!ended && status !== "ready"} onClick={restart}>重新开始</button>
          {options}
        </div>
      </aside>
    </section>
  );
}
