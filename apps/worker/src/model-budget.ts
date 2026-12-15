import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { positiveLimit } from "@supernova/shared";
import { GenerationFailure } from "./generation-failure.js";
import { withTransaction } from "./generation-lease.js";

export const modelContext = new AsyncLocalStorage<({
  attemptId: string;
  leaseGeneration: number;
  stage: string;
  protocolVersion?: 1 | 2;
} | { analysisId: string; runId: string; stage: string })>();

const count = z.int().nonnegative();
const usageSchema = z.object({
  input_tokens: count.optional(),
  output_tokens: count.optional(),
  input_tokens_details: z.object({
    cached_tokens: count.optional(), text_tokens: count.optional(), image_tokens: count.optional(), audio_tokens: count.optional(),
  }).optional(),
  output_tokens_details: z.object({ text_tokens: count.optional(), image_tokens: count.optional() }).optional(),
  seconds: z.number().nonnegative().max(3600).optional(),
});
const pricingSchema = z.object({
  version: z.string().min(1).max(100),
  rates: z.record(z.string(), z.object({
    input: count.optional(), cached: count.optional(), output: count.optional(),
    imageInput: count.optional(), imageOutput: count.optional(), audioInput: count.optional(), second: count.optional(),
  })),
});

export async function reserveModelCall(
  pool: Pool, category: string, model: string, version: string | null, currency = "USD",
) {
  const current = modelContext.getStore();
  if (!current) throw new Error("Model request requires a generation attempt.");
  const limit = Number(process.env.GENERATION_MODEL_CALL_LIMIT ?? 120);
  const maximum = Number.isSafeInteger(limit) && limit > 0 ? limit : 120;
  const custom = Number(process.env.CUSTOM_GENERATION_MODEL_CALL_LIMIT ?? 60);
  const allowed = "protocolVersion" in current && current.protocolVersion === 2
    ? Math.min(maximum, Number.isSafeInteger(custom) && custom > 0 ? custom : 60) : maximum;
  const callId = randomUUID();
  await withTransaction(pool, async (tx) => {
    if ("analysisId" in current) {
      const result = await tx.query(`
        update gameplay_analyses set model_calls = model_calls + 1
        where id = $1 and run_id = $2 and status = 'pending' and model_calls < $3
      `, [current.analysisId, current.runId, positiveLimit(process.env.GAMEPLAY_ANALYSIS_MODEL_CALL_LIMIT, 120)]);
      if (!result.rowCount) throw new GenerationFailure("quota_exceeded");
      await tx.query(`
        insert into agent_usage(id,analysis_id,stage,category,model,pricing_version,currency,status)
        values ($1,$2,$3,$4,$5,$6,$7,'unknown')
      `, [callId, current.analysisId, current.stage, category, model, version, currency]);
      return;
    }
    const result = await tx.query(`
      update generation_attempts set model_calls = model_calls + 1
      where id = $1 and lease_generation = $2 and status = 'running'
        and lease_expires_at > now() and model_calls < $3
    `, [current.attemptId, current.leaseGeneration, allowed]);
    if (!result.rowCount) throw new GenerationFailure("quota_exceeded");
    await tx.query(`
      insert into agent_usage(id,attempt_id,stage,category,model,pricing_version,currency,status)
      values ($1,$2,$3,$4,$5,$6,$7,'unknown')
    `, [callId, current.attemptId, current.stage, category, model, version, currency]);
  });
  return async (result: {
    ok: boolean; requestId?: string | null; usage?: object; amount?: bigint; model?: string;
  }) => {
    const status = !result.ok ? "failed" : result.amount === undefined ? "unknown" : "recorded";
    await pool.query(`
      update agent_usage set model=$2, provider_request_id=$3, usage=$4,
        estimated_nanodollars=$5, status=$6 where id=$1 and status='unknown'
    `, [callId, result.model ?? model, result.requestId?.slice(0, 160), result.usage ?? null, result.amount?.toString(), status]);
  };
}

export function budgetedModelFetch(pool: Pool, request: typeof fetch = fetch): typeof fetch {
  const pricing = process.env.GENERATION_PRICING_JSON ? pricingSchema.parse(JSON.parse(process.env.GENERATION_PRICING_JSON)) : undefined;
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const model = requestModel(init?.body);
    const category = url.pathname.endsWith("/moderations") ? "moderation" :
      url.pathname.includes("/images/") ? "image" : url.pathname.includes("/audio/") ? "transcription" :
      modelContext.getStore()?.stage === "understand_assets" ? "vision" : "text";
    const record = await reserveModelCall(pool, category, model, pricing?.version ?? null);

    const response = await request(input, init);
    const requestId = response.headers.get("x-request-id");
    const raw: unknown = await response.clone().json().catch(() => null);
    const returned = z.object({ model: z.string().max(100).optional(), usage: usageSchema.optional() }).safeParse(raw).data;
    const returnedModel = returned?.model ?? model;
    const usage = returned?.usage;
    const rate = pricing?.rates[returnedModel] ?? pricing?.rates[model];
    const amount = response.ok && category === "moderation" ? 0n : estimate(usage, rate, category);
    await record({ ok: response.ok, model: returnedModel, requestId, usage, amount });
    return response;
  };
}

function requestModel(body: RequestInit["body"]) {
  try {
    const value = body instanceof FormData ? body.get("model") :
      typeof body === "string" ? (JSON.parse(body) as { model?: unknown }).model : undefined;
    return typeof value === "string" && value.length <= 100 ? value : "unknown";
  } catch {
    return "unknown";
  }
}

function estimate(
  usage: z.infer<typeof usageSchema> | undefined,
  rate: z.infer<typeof pricingSchema>["rates"][string] | undefined,
  category: string,
) {
  if (!usage || !rate) return;
  if (category === "transcription" && usage.seconds !== undefined && rate.second !== undefined) {
    return BigInt(Math.round(usage.seconds * rate.second));
  }
  if (usage.input_tokens === undefined || usage.output_tokens === undefined) return;
  const inputImage = usage.input_tokens_details?.image_tokens ?? 0;
  const inputAudio = usage.input_tokens_details?.audio_tokens ?? 0;
  const outputImage = usage.output_tokens_details?.image_tokens ?? 0;
  const cached = usage.input_tokens_details?.cached_tokens ?? 0;
  const buckets = [
    [usage.input_tokens - inputImage - inputAudio - cached, rate.input], [cached, rate.cached ?? rate.input],
    [inputAudio, rate.audioInput],
    [usage.output_tokens - outputImage, rate.output], [inputImage, rate.imageInput], [outputImage, rate.imageOutput],
  ] as const;
  if (buckets.some(([units, price]) => units < 0 || (units > 0 && price === undefined))) return;
  if (category === "image" && outputImage === 0) return;
  return buckets.reduce((total, [units, price]) => total + BigInt(units) * BigInt(price ?? 0), 0n);
}
