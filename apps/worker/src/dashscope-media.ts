import type { Pool } from "pg";
import { z } from "zod";
import { GenerationFailure } from "./generation-failure.js";
import { reserveModelCall } from "./model-budget.js";

const pricingVersion = "dashscope-beijing-2026-12-15";
const responseSchema = z.object({
  code: z.string().optional(),
  request_id: z.string().optional(),
  usage: z.object({
    image_count: z.int().nonnegative().max(4).optional(),
    seconds: z.number().nonnegative().max(300).optional(),
  }).optional(),
  output: z.object({
    choices: z.array(z.object({
      message: z.object({
        content: z.array(z.object({ text: z.string().optional(), image: z.string().optional() })),
      }),
    })),
  }).optional(),
});

export function dashscopeMedia(pool: Pool, apiKey: string, workspaceId?: string, request: typeof fetch = fetch) {
  if (workspaceId && !/^[a-z0-9-]+$/i.test(workspaceId)) throw new Error("Invalid DashScope workspace ID.");
  const origin = workspaceId ? `https://${workspaceId}.cn-beijing.maas.aliyuncs.com` : "https://dashscope.aliyuncs.com";
  const endpoint = origin + "/api/v1/services/aigc/multimodal-generation/generation";

  async function generate(
    category: "image" | "transcription", content: { text: string } | { audio: string },
    parameters: object, signal?: AbortSignal,
  ) {
    const model = category === "image" ? "wan2.6-t2i" : "qwen3-asr-flash";
    const record = await reserveModelCall(pool, category, model, pricingVersion, "CNY");
    const response = await request(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, input: { messages: [{ role: "user", content: [content] }] }, parameters }),
      redirect: "error",
      signal,
    });
    const data = responseSchema.safeParse(await response.json().catch(() => undefined)).data;
    const ok = response.ok && !data?.code;
    const units = category === "image" ? data?.usage?.image_count : data?.usage?.seconds;
    const rate = category === "image" ? 200_000_000 : 220_000;
    const amount = units === undefined ? undefined : BigInt(Math.round(units * rate));
    await record({ ok, requestId: data?.request_id, usage: data?.usage, amount });
    if (!ok) throw new Error(`DashScope ${category} request failed (HTTP ${response.status}).`);
    return data?.output?.choices[0]?.message.content;
  }

  return {
    async image(prompt: string, signal?: AbortSignal) {
      const timeout = AbortSignal.timeout(120_000);
      const output = await generate("image", { text: prompt }, {
        size: "1280*1280", n: 1, prompt_extend: false,
      }, signal ? AbortSignal.any([signal, timeout]) : timeout);
      const image = output?.find((item) => item.image)?.image;
      const url = image ? URL.parse(image) : null;
      if (!url || url.protocol !== "https:" || url.username || url.password || url.port ||
        !/^[a-z0-9-]+\.oss-(?:cn-beijing|accelerate)\.aliyuncs\.com$/.test(url.hostname)) {
        throw new GenerationFailure("invalid_generated_image");
      }
      const response = await request(url, {
        redirect: "error",
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
      });
      if (!response.ok || !response.body) throw new Error("DashScope image download failed.");
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.byteLength;
        if (size > 8 * 1024 * 1024) throw new GenerationFailure("invalid_generated_image");
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, size);
    },
    async transcribe({ wav, signal }: { wav: Buffer; signal?: AbortSignal }) {
      const timeout = AbortSignal.timeout(45_000);
      const output = await generate("transcription", { audio: `data:audio/wav;base64,${wav.toString("base64")}` }, {
        asr_options: { enable_itn: false },
      }, signal ? AbortSignal.any([signal, timeout]) : timeout);
      const parts = output?.flatMap(({ text }) => text === undefined ? [] : [text]);
      if (!parts?.length) throw new Error("DashScope transcription response was incomplete.");
      return parts.join("");
    },
  };
}
