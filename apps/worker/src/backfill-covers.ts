import { createHash } from "node:crypto";
import { S3Client } from "@aws-sdk/client-s3";
import { legacyCoverKey, manifestSchema } from "@supernova/shared";
import { Pool } from "pg";
import { z } from "zod";
import { createArtifactStore } from "./version-artifacts.js";

const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, GAME_CHECK_URL } = process.env;
if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY || !GAME_CHECK_URL) {
  throw new Error("Object storage and game checker configuration is required.");
}

const client = new S3Client({
  endpoint: S3_ENDPOINT, region: process.env.S3_REGION ?? "us-east-1", forcePathStyle: true,
  credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
});
const pool = new Pool({
  host: process.env.DATABASE_HOST, database: process.env.POSTGRES_DB,
  user: process.env.POSTGRES_USER, password: process.env.POSTGRES_PASSWORD,
});
const store = createArtifactStore(client, S3_BUCKET);
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const capture = z.object({ passed: z.literal(true), screenshot: z.string().max(4_000_000) });

try {
  const { rows } = await pool.query<{ id: string; game_id: string; manifest_sha256: string }>(`
    select id, game_id, manifest_sha256 from game_versions
    where verification->>'screenshotSha256' is null
    order by game_id, version_no
  `);
  for (const version of rows) {
    try {
      const key = legacyCoverKey(version.game_id, version.id);
      if (await store.read(key)) continue;
      const prefix = `games/${version.game_id}/versions/${version.id}/`;
      const raw = await store.read(prefix + "manifest.json");
      if (!raw || digest(raw) !== version.manifest_sha256) throw new Error("Manifest is unavailable or invalid.");
      const manifest = manifestSchema.parse(JSON.parse(Buffer.from(raw).toString("utf8")));
      if (manifest.gameId !== version.game_id || manifest.versionId !== version.id) throw new Error("Manifest version mismatch.");
      async function read(resource: { path: string; bytes: number; sha256: string }) {
        const bytes = await store.read(prefix + resource.path);
        if (!bytes || bytes.length !== resource.bytes || digest(bytes) !== resource.sha256) {
          throw new Error(`Artifact failed verification: ${resource.path}`);
        }
        return Buffer.from(bytes).toString("base64");
      }
      const bundle = await read(manifest.entry);
      const assets = await Promise.all(manifest.assets.map(async ({ id, mediaType, ...resource }) =>
        ({ id, mediaType, bytes: await read(resource) })));
      const response = await fetch(new URL("/capture-cover", GAME_CHECK_URL), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bundle, assets, protocolVersion: manifest.runtime.protocolVersion }),
        signal: AbortSignal.timeout(95_000),
      });
      if (!response.ok) throw new Error(`Game checker returned HTTP ${response.status}.`);
      const result = capture.safeParse(await response.json());
      if (!result.success) throw new Error("Game checker could not capture a screenshot.");
      const png = Buffer.from(result.data.screenshot, "base64");
      if (png.length > 3_000_000 || png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
        throw new Error("Game checker returned an invalid PNG.");
      }
      await store.putIfAbsent(key, png, "image/png");
      console.log(`Captured cover for ${version.id}`);
    } catch (error) {
      process.exitCode = 1;
      console.error(`Cover for ${version.id}: ${error instanceof Error ? error.message : "capture failed"}`);
    }
  }
} finally {
  await pool.end();
  client.destroy();
}
