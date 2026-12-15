import { createHash } from "node:crypto";
import { manifestSchema, publicationMetadata } from "@supernova/shared";
import type { Pool } from "pg";
import type { PgBoss } from "pg-boss";
import { z } from "zod";
import { withTransaction } from "./generation-lease.js";
import { customScreenshotKey, savedCustomVerification } from "./custom-game-test.js";
import type { InputModerator } from "./input-review.js";
import type { ObjectStore } from "./version-artifacts.js";
import { readStageResult } from "./stage-results.js";

type Decision = "approved" | "rejected" | "needs_review";
type Candidate = {
  game_id: string; version_id: string; metadata_snapshot: unknown;
  manifest_object_key: string; manifest_sha256: string;
  generation_mode: string; runtime_protocol_version: number; verification: unknown; attempt_id: string;
};
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const proofSchema = z.strictObject({
  revision: z.int().min(0).max(2), manifestSha256: sha256, bundleSha256: sha256, screenshotSha256: sha256,
});

export async function readPublicationScreenshot(
  pool: Pool, store: ObjectStore, candidate: Candidate, manifest: z.infer<typeof manifestSchema>,
) {
  if (candidate.runtime_protocol_version !== manifest.runtime.protocolVersion) return null;
  if (candidate.generation_mode === "preset" && manifest.runtime.protocolVersion === 1) return undefined;
  const proof = proofSchema.safeParse(candidate.verification).data;
  if (candidate.generation_mode !== "custom" || manifest.runtime.protocolVersion !== 2 ||
      !proof || proof.manifestSha256 !== candidate.manifest_sha256 || proof.bundleSha256 !== manifest.entry.sha256) return null;
  const test = await readStageResult(pool, candidate.attempt_id, "test_game", savedCustomVerification, proof.revision);
  if (!test?.result?.passed || test.bundleSha256 !== proof.bundleSha256 ||
      test.screenshotSha256 !== proof.screenshotSha256) return null;
  const bytes = await store.read(customScreenshotKey(candidate.attempt_id, proof.screenshotSha256));
  return bytes && digest(bytes) === proof.screenshotSha256 ? bytes : null;
}

export async function resolvePublication(pool: Pool, requestId: string, decision: Decision, reason: string | null) {
  await withTransaction(pool, async (tx) => {
    const { rows: [game] } = await tx.query(`
      select g.id, g.publication_revision, g.visibility
      from games g join publication_requests p on p.game_id = g.id where p.id = $1 for update of g
    `, [requestId]);
    if (!game) return;
    const { rows: [request] } = await tx.query("select * from publication_requests where id=$1 for update", [requestId]);
    if (!request || !["checking", "needs_review"].includes(request.status)) return;
    if (game.visibility === "restricted" || game.publication_revision !== request.publication_revision) {
      await tx.query("update publication_requests set status='superseded', reviewed_at=now() where id=$1", [requestId]);
      return;
    }
    if (decision === "approved") {
      const values = publicationMetadata.parse(request.metadata_snapshot);
      const metadata = {
        ...values,
        ...(values.coverAssetId ? { coverUrl: `/api/games/${game.id}/cover/${request.version_id}` } : {}),
      };
      await tx.query(`
        update games set visibility='published', current_published_version_id=$2,
          published_metadata=$3, published_at=case when visibility = 'published' then published_at else now() end
        where id=$1
      `, [game.id, request.version_id, metadata]);
    }
    await tx.query("update publication_requests set status=$2, review_reason=$3, reviewed_at=now() where id=$1", [requestId, decision, reason]);
  });
}

export async function startPublicationConsumer(pool: Pool, boss: PgBoss, store: ObjectStore, moderate: InputModerator) {
  await boss.work("game-publication", { includeMetadata: true, pollingIntervalSeconds: 1 }, async ([job]) => {
    const { requestId, decision } = z.object({
      requestId: z.uuid(), decision: z.enum(["approved", "rejected"]).optional(),
    }).parse(job.data);
    if (decision === "rejected") {
      await resolvePublication(pool, requestId, decision, "人工审核未通过。");
      return;
    }
    const claimed = await pool.query(decision === "approved" ?
      "select id from publication_requests where id=$1 and status='needs_review'" :
      "update publication_requests set status='checking' where id=$1 and status in ('pending','checking')", [requestId]);
    if (!claimed.rowCount) return;
    const { rows: [candidate] } = await pool.query<Candidate>(`
      select p.game_id,p.version_id,p.metadata_snapshot,v.manifest_object_key,v.manifest_sha256,
        v.runtime_protocol_version,v.generation_mode,v.verification,v.attempt_id
      from publication_requests p join game_versions v on v.id=p.version_id and v.game_id=p.game_id where p.id=$1
    `, [requestId]);
    try {
      const manifestBytes = candidate && await store.read(candidate.manifest_object_key);
      const manifest = manifestBytes && candidate && digest(manifestBytes) === candidate.manifest_sha256
        ? parseManifest(manifestBytes) : undefined;
      const metadata = publicationMetadata.safeParse(candidate?.metadata_snapshot);
      if (!manifest || !candidate || !metadata.success || manifest.gameId !== candidate.game_id || manifest.versionId !== candidate.version_id) {
        await resolvePublication(pool, requestId, "rejected", "版本资料或清单校验失败。");
        return;
      }
      const screenshot = await readPublicationScreenshot(pool, store, candidate, manifest);
      if (screenshot === null) {
        await resolvePublication(pool, requestId, "rejected", "自定义游戏的测试证据校验失败。");
        return;
      }
      if (metadata.data.coverAssetId && !manifest.assets.some((asset) =>
        asset.id === metadata.data.coverAssetId && asset.mediaType.startsWith("image/"))) {
        await resolvePublication(pool, requestId, "rejected", "封面素材不可用。");
        return;
      }
      const { title, description, instructions, tags } = metadata.data;
      let review = decision === "approved" ? "allowed" :
        await moderate([{ type: "text", text: [title, description, instructions, ...tags].join("\n") }], job.signal);
      for (const resource of [manifest.entry, ...manifest.assets]) {
        if (review === "rejected") break;
        job.signal.throwIfAborted();
        const bytes = await store.read(`games/${manifest.gameId}/versions/${manifest.versionId}/${resource.path}`);
        if (!bytes || bytes.length !== resource.bytes || digest(bytes) !== resource.sha256) {
          await resolvePublication(pool, requestId, "rejected", "游戏包资源校验失败。");
          return;
        }
        if (!decision && resource.mediaType.startsWith("image/")) {
          const result = await moderate([{
            type: "image_url",
            image_url: { url: `data:${resource.mediaType};base64,${Buffer.from(bytes).toString("base64")}` },
          }], job.signal);
          if (result !== "allowed") review = result;
        }
      }
      if (screenshot && !decision && review !== "rejected") {
        const result = await moderate([{
          type: "image_url", image_url: { url: `data:image/png;base64,${Buffer.from(screenshot).toString("base64")}` },
        }], job.signal);
        if (result !== "allowed") review = result;
      }
      job.signal.throwIfAborted();
      if (review === "allowed") await resolvePublication(pool, requestId, "approved", null);
      else if (review === "rejected") await resolvePublication(pool, requestId, "rejected", "发布内容未通过审核。");
      else await resolvePublication(pool, requestId, "needs_review", "发布内容需要人工审核。");
    } catch (error) {
      if (job.retryCount < job.retryLimit) throw error;
      await resolvePublication(pool, requestId, "needs_review", "自动检查暂时不可用，需要人工审核。");
    }
  });
}

function parseManifest(bytes: Uint8Array) {
  try { return manifestSchema.safeParse(JSON.parse(Buffer.from(bytes).toString("utf8"))).data; }
  catch { return undefined; }
}
