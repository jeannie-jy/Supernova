import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { S3Client } from "@aws-sdk/client-s3";
import { legacyCoverKey, protocolForMode, publicationMetadata, versionScreenshotKey } from "@supernova/shared";
import { Pool } from "pg";
import { z } from "zod";
import { withTransaction } from "./generation-lease.js";
import { createArtifactStore, uploadVersion, type ObjectStore } from "./version-artifacts.js";

const root = fileURLToPath(new URL("../../../samples/published-games/", import.meta.url));
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const samplesSchema = z.array(z.object({
  id: z.uuid(),
  metadata: publicationMetadata,
  publishedAt: z.iso.datetime(),
  author: z.string().trim().min(1),
  versionId: z.uuid(),
  versionNo: z.int().positive(),
  attemptId: z.uuid(),
  manifestSha256: sha256,
  verification: z.object({
    revision: z.int().nonnegative(),
    ruleIds: z.array(z.string()),
    endingMode: z.enum(["finite", "endless"]),
    gameplaySha256: sha256,
    manifestSha256: sha256,
    bundleSha256: sha256,
    screenshotSha256: sha256,
  }).nullable(),
  hasCover: z.boolean(),
})).min(1);

function digest(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

function sampleId(kind: "author" | "task", id: string) {
  const hash = createHash("sha256").update(`supernova:published-sample:${kind}:${id}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

async function uploadCover(directory: string, storage: ObjectStore, key: string, expected?: string) {
  const bytes = await readFile(join(directory, "cover.png"));
  const checksum = digest(bytes);
  if (expected && expected !== checksum) throw new Error("Sample cover digest mismatch.");
  await storage.putIfAbsent(key, bytes, "image/png");
  const stored = await storage.read(key);
  if (!stored || digest(stored) !== checksum) throw new Error("Stored sample cover digest mismatch.");
}

const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env;
if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
  throw new Error("Object storage configuration is incomplete.");
}
const samples = samplesSchema.parse(JSON.parse(await readFile(join(root, "index.json"), "utf8")));
const s3 = new S3Client({
  endpoint: S3_ENDPOINT, region: process.env.S3_REGION ?? "us-east-1", forcePathStyle: true,
  credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
});
const storage = createArtifactStore(s3, S3_BUCKET);
const pool = new Pool({
  host: process.env.DATABASE_HOST, database: process.env.POSTGRES_DB,
  user: process.env.POSTGRES_USER, password: process.env.POSTGRES_PASSWORD,
});

try {
  await withTransaction(pool, async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtextextended('supernova:published-samples', 0))");
    for (const sample of samples) {
      const { id, author, metadata, versionId, versionNo, attemptId, verification, publishedAt } = sample;
      const authorId = sampleId("author", id);
      const taskId = sampleId("task", id);
      const { rows: [existing] } = await tx.query(
        `select g.owner_id, v.id as version_id, v.manifest_sha256, a.task_id
         from games g left join game_versions v on v.game_id=g.id and v.id=$2
         left join generation_attempts a on a.id=v.attempt_id where g.id=$1`, [id, versionId]);
      if (existing && (existing.owner_id !== authorId || existing.version_id !== versionId ||
          existing.task_id !== taskId || existing.manifest_sha256 !== sample.manifestSha256)) {
        throw new Error(`Game ID is already in use: ${id}`);
      }

      const directory = join(root, id);
      const { manifest, manifestHash, manifestObjectKey } = await uploadVersion(directory, storage, id);
      if (manifest.versionId !== versionId || manifestHash !== sample.manifestSha256 ||
          (verification && (verification.manifestSha256 !== manifestHash || verification.bundleSha256 !== manifest.entry.sha256))) {
        throw new Error(`Sample metadata does not match manifest for ${id}.`);
      }
      if (metadata.coverAssetId && !manifest.assets.some(({ id, mediaType }) =>
        id === metadata.coverAssetId && mediaType.startsWith("image/"))) {
        throw new Error(`Sample cover asset is missing for ${id}.`);
      }
      if (sample.hasCover) {
        const key = verification ? versionScreenshotKey(attemptId, verification.screenshotSha256) : legacyCoverKey(id, versionId);
        await uploadCover(directory, storage, key, verification?.screenshotSha256);
      }
      if (existing) continue;

      const mode = manifest.runtime.protocolVersion === 2 ? "custom" : "preset";
      const snapshot = { mode, protocolVersion: protocolForMode(mode), idea: metadata.description, attachments: [] };
      const publishedMetadata = {
        ...metadata,
        ...(sample.hasCover ? { coverUrl: `/api/games/${id}/cover/${versionId}` } : {}),
      };
      await tx.query("insert into users (id, display_name) values ($1,$2) on conflict (id) do nothing", [authorId, author]);
      await tx.query("insert into games (id, owner_id) values ($1,$2)", [id, authorId]);
      await tx.query(`insert into generation_tasks (id, game_id, submitted_by, idempotency_key, input_snapshot, status, created_at)
        values ($1,$2,$3,'published-sample',$4,'succeeded',$5)`, [taskId, id, authorId, snapshot, publishedAt]);
      await tx.query(`insert into generation_attempts (id, task_id, attempt_no, status, stage, started_at, finished_at)
        values ($1,$2,1,'succeeded','register_version',$3,$3)`, [attemptId, taskId, publishedAt]);
      await tx.query(`insert into game_versions (id, game_id, attempt_id, version_no, manifest_object_key, manifest_sha256,
        resource_index, runtime_protocol_version, generation_mode, verification, created_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [
        versionId, id, attemptId, versionNo, manifestObjectKey, manifestHash,
        JSON.stringify([manifest.entry, ...manifest.assets]), manifest.runtime.protocolVersion, mode, verification, publishedAt,
      ]);
      await tx.query(`update games set visibility='published', current_published_version_id=$2,
        published_metadata=$3, publication_revision=1, published_at=$4 where id=$1`, [id, versionId, publishedMetadata, publishedAt]);
    }
  });
  console.log(`Verified ${samples.length} published game samples.`);
} finally {
  await pool.end();
  s3.destroy();
}
