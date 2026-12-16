import type OpenAI from "openai";
import type { ModerationMultiModalInput } from "openai/resources/moderations";
import type { Pool } from "pg";
import { generationSnapshotSchema, type draftReviewEvidence } from "@supernova/shared";
import type { z } from "zod";
import { withTransaction } from "./generation-lease.js";
import type { ReviewDecision, WorkflowStage } from "./generation-workflow.js";

export async function moderateInput(
  client: OpenAI,
  input: ModerationMultiModalInput[],
  signal?: AbortSignal,
): Promise<ReviewDecision> {
  const response = await client.moderations.create({
    model: process.env.OPENAI_MODERATION_MODEL || "omni-moderation-latest",
    input,
  }, { signal });
  if (!response.results.length) throw new Error("Input moderation returned no results.");
  if (response.results.some((result) => result.flagged)) return "rejected";
  const configured = Number(process.env.INPUT_REVIEW_SCORE_THRESHOLD);
  const threshold = configured > 0 && configured < 1 ? configured : 0.75;
  return response.results.some((result) => Object.values(result.category_scores).some((score) => score >= threshold))
    ? "needs_review" : "allowed";
}

export type InputModerator = (input: ModerationMultiModalInput[], signal?: AbortSignal) => Promise<ReviewDecision>;
export type AttachmentLoader = (userId: string, attachmentId: string, signal?: AbortSignal) => Promise<{
  text?: string; images?: string[]; transcript?: string;
}>;

export async function reviewDraft(
  input: Pick<ReturnType<typeof generationSnapshotSchema.parse>, "idea" | "attachments">,
  userId: string, moderate: InputModerator, load: AttachmentLoader, signal?: AbortSignal,
  evidence?: z.infer<typeof draftReviewEvidence>,
) {
  let decision: ReviewDecision = "allowed";
  async function check(payload: ModerationMultiModalInput[], source: z.infer<typeof draftReviewEvidence>[number]) {
    signal?.throwIfAborted();
    const result = await moderate(payload, signal);
    if (result !== "allowed") {
      decision = result;
      if (evidence && evidence.length < 12) evidence.push(source);
    }
    return result === "rejected";
  }

  if (await check([{ type: "text", text: input.idea }], { source: "idea" })) return decision;
  for (const { id, purpose } of input.attachments) {
    if (purpose && await check([{ type: "text", text: purpose }], { source: "purpose", attachmentId: id })) return decision;
    const { text, images, transcript } = await load(userId, id, signal);
    for (const [source, content] of [["document", text], ["transcript", transcript]] as const) {
      for (const chunk of content?.match(/[\s\S]{1,6000}/gu) ?? []) {
        if (await check([{ type: "text", text: chunk }], { source, attachmentId: id, excerpt: chunk.slice(0, 360) })) {
          return decision;
        }
      }
    }
    if (images?.length && await check(images.map((image) => ({
        type: "image_url", image_url: { url: "data:image/png;base64," + image },
    })), { source: "image", attachmentId: id })) return decision;
  }
  return decision;
}

export function createInputReview(pool: Pool, moderate: InputModerator, load: AttachmentLoader): WorkflowStage {
  return async (stage, attemptId, signal, leaseGeneration) => {
    if (stage !== "review_input") return;
    const { rows: [task] } = await pool.query<{
      submitted_by: string; input_snapshot: unknown; decision: ReviewDecision | null;
    }>(`
      select t.submitted_by, t.input_snapshot, r.decision
      from generation_attempts a join generation_tasks t on t.id = a.task_id
      left join input_reviews r on r.attempt_id = a.id where a.id = $1
    `, [attemptId]);
    if (!task) throw new Error("Generation input unavailable.");
    if (task.decision) return task.decision;
    const decision = await reviewDraft(generationSnapshotSchema.parse(task.input_snapshot), task.submitted_by, moderate, load, signal);
    signal?.throwIfAborted();
    const reason = { allowed: "automatic_pass", rejected: "automatic_flag", needs_review: "manual_review_required" }[decision];
    await withTransaction(pool, async (tx) => {
      const guard = await tx.query(`
        select id from generation_attempts
        where id = $1 and lease_generation = $2 and status = 'running' and lease_expires_at > now()
        for update
      `, [attemptId, leaseGeneration]);
      if (!guard.rowCount) throw new Error("Generation lease expired.");
      await tx.query("insert into input_reviews (attempt_id, decision, reason_code) values ($1,$2,$3)", [
        attemptId, decision, reason,
      ]);
    });
    return decision;
  };
}
