import type { S3Client } from "@aws-sdk/client-s3";
import type OpenAI from "openai";
import type { ModerationMultiModalInput } from "openai/resources/moderations";
import type { Pool } from "pg";
import { z } from "zod";
import { parseAttachment } from "./attachment-parser.js";
import { withTransaction } from "./generation-lease.js";
import type { ReviewDecision, WorkflowStage } from "./generation-workflow.js";

export const taskSnapshot = z.object({
  idea: z.string().min(1).max(4000),
  attachments: z.array(z.object({ id: z.uuid(), purpose: z.string().max(250) })).max(5),
});

export async function moderateInput(
  client: OpenAI,
  input: ModerationMultiModalInput[],
  signal?: AbortSignal,
): Promise<ReviewDecision> {
  const response = await client.moderations.create({
    model: process.env.OPENAI_MODERATION_MODEL || "omni-moderation-latest",
    input,
  }, { signal });
  if (!response.results.length) return "needs_review";
  if (response.results.some((result) => result.flagged)) return "rejected";
  const configured = Number(process.env.INPUT_REVIEW_SCORE_THRESHOLD);
  const threshold = configured > 0 && configured < 1 ? configured : 0.75;
  return response.results.some((result) => Object.values(result.category_scores).some((score) => score >= threshold))
    ? "needs_review" : "allowed";
}

export type InputModerator = (input: ModerationMultiModalInput[], signal?: AbortSignal) => Promise<ReviewDecision>;
type AttachmentLoader = (userId: string, attachmentId: string) => Promise<{
  text?: string; images?: string[]; transcript?: string;
}>;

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
    const { idea, attachments } = taskSnapshot.parse(task.input_snapshot);
    let decision = await moderate([
      { type: "text", text: [idea, ...attachments.map(({ purpose }) => purpose)].join("\n") },
    ], signal);
    for (const { id } of attachments) {
      if (decision === "rejected") break;
      signal?.throwIfAborted();
      const { text, images, transcript } = await load(task.submitted_by, id);
      const inputs: ModerationMultiModalInput[][] = [];
      for (const content of [text, transcript]) {
        for (const chunk of content?.match(/[\s\S]{1,6000}/gu) ?? []) {
          inputs.push([{ type: "text", text: chunk }]);
        }
      }
      if (images?.length) inputs.push(images.map((image) => ({
        type: "image_url", image_url: { url: "data:image/png;base64," + image },
      })));
      for (const input of inputs) {
        const result = await moderate(input, signal);
        if (result === "rejected") {
          decision = result;
          break;
        }
        if (result === "needs_review") decision = result;
      }
    }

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

export function inputReviewStage(pool: Pool, client: OpenAI, storage: S3Client, bucket: string) {
  return createInputReview(pool, (input, signal) => moderateInput(client, input, signal),
    (userId, attachmentId) => parseAttachment(pool, storage, bucket, userId, attachmentId));
}
