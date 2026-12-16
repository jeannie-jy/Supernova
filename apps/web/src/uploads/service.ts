import { createHash, randomUUID } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { attachmentFormat } from "@supernova/shared";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { uploads } from "../db/schema";

export const registrationSchema = z.object({
  filename: z.string().trim().min(1).max(255).regex(/^[^/\\\u0000-\u001f\u007f]+$/),
  bytes: z.int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

const signatureSeconds = 300;

function storage(publicAccess = false) {
  const endpoint = publicAccess ? process.env.S3_PUBLIC_ENDPOINT : process.env.S3_ENDPOINT;
  const { S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env;
  if (!endpoint || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    throw new Error("Upload storage configuration is incomplete.");
  }
  return {
    bucket: S3_BUCKET,
    client: new S3Client({
      endpoint,
      region: process.env.S3_REGION ?? "us-east-1",
      forcePathStyle: true,
      credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
    }),
  };
}

export async function readReviewUpload(file: {
  filename: string; objectKey: string | null; mediaType: string; byteSize: number; sha256: string;
}, signal: AbortSignal) {
  const format = attachmentFormat(file.filename);
  if (!file.objectKey || !format || file.mediaType !== format.mediaType ||
      file.byteSize < 1 || file.byteSize > format.maxBytes) return undefined;
  const { client, bucket } = storage();
  const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: file.objectKey }), { abortSignal: signal });
  if (!result.Body) return undefined;
  if (result.ContentLength !== file.byteSize) {
    if ("destroy" in result.Body) result.Body.destroy();
    return undefined;
  }
  const bytes = await result.Body.transformToByteArray();
  if (bytes.byteLength !== file.byteSize || createHash("sha256").update(bytes).digest("hex") !== file.sha256) return undefined;
  return bytes;
}

function attachmentKey(userId: string, id: string) {
  return `private/uploads/${userId}/${id}`;
}

export async function registerUpload(userId: string, input: z.infer<typeof registrationSchema>) {
  const format = attachmentFormat(input.filename);
  if (!format) return { error: "unsupported_format" } as const;
  if (input.bytes > format.maxBytes) return { error: "file_too_large" } as const;

  const id = randomUUID();
  const expiresAt = new Date(Date.now() + signatureSeconds * 1000);
  const checksum = Buffer.from(input.sha256, "hex").toString("base64");
  const { client, bucket } = storage(true);
  try {
    const url = await getSignedUrl(client, new PutObjectCommand({
      Bucket: bucket,
      Key: attachmentKey(userId, id),
      ContentLength: input.bytes,
      ContentType: format.mediaType,
      ChecksumSHA256: checksum,
    }), {
      expiresIn: signatureSeconds,
      signableHeaders: new Set(["content-type"]),
      unhoistableHeaders: new Set(["x-amz-checksum-sha256"]),
    });
    await db.insert(uploads).values({
      id, userId, filename: input.filename, mediaType: format.mediaType,
      byteSize: input.bytes, sha256: input.sha256, expiresAt,
    });
    return {
      id, url, expiresAt,
      headers: { "Content-Type": format.mediaType, "x-amz-checksum-sha256": checksum },
    };
  } finally {
    client.destroy();
  }
}

function matchesFormat(bytes: Buffer, mediaType: string) {
  const starts = (hex: string) => bytes.subarray(0, hex.length / 2).equals(Buffer.from(hex, "hex"));
  switch (mediaType) {
    case "image/png": return starts("89504e470d0a1a0a");
    case "image/jpeg": return starts("ffd8ff");
    case "image/webp": return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    case "video/mp4": {
      const brand = bytes.toString("ascii", 8, 12);
      return bytes.length >= 16 && bytes.toString("ascii", 4, 8) === "ftyp" &&
        /^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash|MSNV)$/.test(brand);
    }
    case "application/pdf": return bytes.toString("ascii", 0, 5) === "%PDF-";
    default: {
      try {
        return !/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/.test(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      } catch {
        return false;
      }
    }
  }
}

export async function completeUpload(userId: string, id: string) {
  const owns = and(eq(uploads.id, id), eq(uploads.userId, userId));
  const [upload] = await db.select().from(uploads).where(owns);
  if (!upload) return undefined;
  if (upload.status !== "pending") return { id, status: upload.status, reason: upload.failureCode };

  const key = attachmentKey(userId, id);
  let reason: string | null = upload.expiresAt < new Date() ? "upload_expired" : null;
  if (!reason) {
    const { client, bucket } = storage();
    try {
      const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), {
        abortSignal: AbortSignal.timeout(30_000),
      });
      if (!object.Body || object.ContentLength !== upload.byteSize) {
        if (object.Body && "destroy" in object.Body) object.Body.destroy();
        reason = "size_mismatch";
      } else {
        const bytes = Buffer.from(await object.Body.transformToByteArray());
        if (bytes.length !== upload.byteSize) reason = "size_mismatch";
        else if (createHash("sha256").update(bytes).digest("hex") !== upload.sha256) reason = "checksum_mismatch";
        else if (!matchesFormat(bytes, upload.mediaType)) reason = "format_mismatch";
      }
    } catch (error) {
      if (error instanceof S3ServiceException && error.name === "NoSuchKey") {
        return { id, status: "pending", reason: "upload_missing" } as const;
      }
      throw error;
    } finally {
      client.destroy();
    }
  }

  await db.update(uploads).set({
    status: reason ? "rejected" : "ready",
    failureCode: reason,
    objectKey: reason ? null : key,
  }).where(and(owns, eq(uploads.status, "pending")));
  const [result] = await db.select({ status: uploads.status, reason: uploads.failureCode }).from(uploads).where(owns);
  return result && { id, ...result };
}
