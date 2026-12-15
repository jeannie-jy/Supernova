import { createHash } from "node:crypto";
import { generationSnapshotSchema, manifestSchema, publicationMetadata } from "@supernova/shared";
import type { Pool } from "pg";
import type { PgBoss } from "pg-boss";
import { z } from "zod";
import { withTransaction } from "./generation-lease.js";
import { customScreenshotKey, savedCustomVerification } from "./custom-game-test.js";
import type { InputModerator } from "./input-review.js";
import type { ObjectStore } from "./version-artifacts.js";
import { readStageResult } from "./stage-results.js";
import { verifiedGameplay } from "./frozen-gameplay.js";

type Decision = "approved" | "rejected" | "needs_review";
type Candidate = {
  game_id: string; version_id: string; metadata_snapshot: unknown;
  manifest_object_key: string; manifest_sha256: string;
  generation_mode: string; runtime_protocol_version: number; verification: unknown; attempt_id: string; input_snapshot: unknown;
};
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const proofSchema = z.strictObject({
  revision: z.int().min(0).max(2), manifestSha256: sha256, bundleSha256: sha256, screenshotSha256: sha256,
  gameplaySha256: sha256.optional(),
  endingMode: z.enum(["finite", "endless"]).optional(),
  ruleIds: z.array(z.string()).max(25).optional(),
});
const presetTest = z.object({ result: z.object({ passed: z.boolean(), screenshotSha256: sha256 }) });

function coversRules(expected: string[], actual: string[] | undefined) {
  const ids = new Set(actual);
  return actual?.length === expected.length && expected.every((id) => ids.has(id));
}

export async function readPublicationScreenshot(
  pool: Pool, store: ObjectStore, candidate: Candidate, manifest: z.infer<typeof manifestSchema>,
) {
  if (candidate.runtime_protocol_version !== manifest.runtime.protocolVersion) return null;
  const preset = candidate.generation_mode === "preset" && manifest.runtime.protocolVersion === 1;
  const custom = candidate.generation_mode === "custom" && manifest.runtime.protocolVersion === 2;
  if (!preset && !custom) return null;
  const snapshot = generationSnapshotSchema.safeParse(candidate.input_snapshot);
  const gameplay = snapshot.data?.gameplay;
  const hasGameplay = Boolean(candidate.input_snapshot && typeof candidate.input_snapshot === "object" && "gameplay" in candidate.input_snapshot);
  if (hasGameplay && (!gameplay || !verifiedGameplay(gameplay))) return null;
  if (preset && !gameplay) return undefined;
  const proof = proofSchema.safeParse(candidate.verification).data;
  if (!proof || proof.manifestSha256 !== candidate.manifest_sha256 || proof.bundleSha256 !== manifest.entry.sha256 ||
      proof.gameplaySha256 !== gameplay?.sha256 || proof.endingMode !== gameplay?.spec.ending.mode) return null;
  const ruleIds = gameplay && [...gameplay.spec.rules.map(({ id }) => id), gameplay.spec.ending.id];
  if (ruleIds && !coversRules(ruleIds, proof.ruleIds)) return null;
  try {
    if (preset) {
      const test = await readStageResult(pool, candidate.attempt_id, "test_game", presetTest, proof.revision, gameplay?.sha256);
      if (!test?.result.passed || test.result.screenshotSha256 !== proof.screenshotSha256) return null;
    } else {
      const test = await readStageResult(pool, candidate.attempt_id, "test_game", savedCustomVerification, proof.revision, gameplay?.sha256);
      if (!test?.result?.passed || test.bundleSha256 !== proof.bundleSha256 || test.screenshotSha256 !== proof.screenshotSha256 ||
          (gameplay && (test.endingMode !== proof.endingMode || !coversRules(ruleIds!, test.ruleIds)))) return null;
    }
  } catch (error) {
    if (error instanceof z.ZodError || (error instanceof Error && error.message === "Stage result gameplay digest does not match.")) return null;
    throw error;
  }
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
        v.runtime_protocol_version,v.generation_mode,v.verification,v.attempt_id,t.input_snapshot
      from publication_requests p join game_versions v on v.id=p.version_id and v.game_id=p.game_id
      join generation_attempts a on a.id=v.attempt_id join generation_tasks t on t.id=a.task_id where p.id=$1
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
        await resolvePublication(pool, requestId, "rejected", "游戏版本的测试证据校验失败。");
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
