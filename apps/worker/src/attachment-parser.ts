import { createHash } from "node:crypto";
import { GetObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import type { Pool } from "pg";
import { z } from "zod";

const parsedAttachment = z.object({
  text: z.string().max(60_000).optional(),
  images: z.array(z.string()).max(3).optional(),
  audio: z.string().optional(),
  durationSeconds: z.number().positive().max(30).optional(),
});
const readableErrors: Record<string, string> = {
  pdf_page_limit: "PDF 最多支持 20 页。",
  media_pixel_limit: "图片或视频分辨率超过上限。",
  video_duration_limit: "视频最多支持 30 秒。",
  invalid_or_over_limit: "附件损坏或解析超限。",
  invalid_input: "附件格式或大小无效。",
};

export async function parseAttachment(
  pool: Pool, client: S3Client, bucket: string, userId: string, attachmentId: string,
  options: {
    parserUrl?: string;
    signal?: AbortSignal;
    transcribe?: (audio: { attachmentId: string; wav: Buffer; durationSeconds: number; signal?: AbortSignal }) => Promise<string>;
  } = {},
) {
  const parserUrl = options.parserUrl ?? process.env.ATTACHMENT_PARSER_URL;
  const timeout = (ms: number) => options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
  if (!parserUrl) throw new Error("附件解析服务未配置。");
  const [attachment] = (await pool.query<{
    object_key: string; byte_size: number; sha256: string; media_type: string;
  }>(
    "select object_key, byte_size, sha256, media_type from uploads where id = $1 and user_id = $2 and status = 'ready'",
    [attachmentId, userId],
  )).rows;
  if (!attachment) throw new Error("附件暂不可用。");

  const blob = await client.send(new GetObjectCommand({ Bucket: bucket, Key: attachment.object_key }), {
    abortSignal: timeout(15_000),
  });
  if (!blob.Body || blob.ContentLength !== attachment.byte_size) {
    if (blob.Body && "destroy" in blob.Body) blob.Body.destroy();
    throw new Error("附件大小不符。");
  }
  const bytes = await blob.Body.transformToByteArray();
  if (createHash("sha256").update(bytes).digest("hex") !== attachment.sha256) throw new Error("附件校验值不符。");

  const response = await fetch(parserUrl, {
    method: "POST",
    headers: { "Content-Type": attachment.media_type },
    body: Buffer.from(bytes),
    signal: timeout(30_000),
  });
  if (!response.ok) {
    const error: unknown = await response.json().catch(() => undefined);
    const code = z.object({ error: z.string() }).safeParse(error).data?.error;
    throw new Error(code && Object.hasOwn(readableErrors, code) ? readableErrors[code] : "附件解析服务暂不可用。");
  }
  const parsed = parsedAttachment.parse(await response.json());
  if (!options.transcribe || !parsed.audio || !parsed.durationSeconds) return { attachmentId, ...parsed };
  const { audio, ...media } = parsed;
  const transcript = await options.transcribe({
    attachmentId, wav: Buffer.from(audio, "base64"), durationSeconds: parsed.durationSeconds, signal: options.signal,
  });
  return { attachmentId, ...media, transcript };
}
