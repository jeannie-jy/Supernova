import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import { manifestSchema } from "@supernova/shared";
import type { Pool } from "pg";

type FileMetadata = { path: string; mediaType: string; bytes: number; sha256: string };
export type ObjectStore = {
  read(key: string): Promise<Uint8Array | undefined>;
  putIfAbsent(key: string, bytes: Uint8Array, mediaType: string): Promise<void>;
};

function hash(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

function matches(bytes: Uint8Array, metadata: FileMetadata) {
  return bytes.length === metadata.bytes && hash(bytes) === metadata.sha256;
}

export function createArtifactStore(client: S3Client, bucket: string): ObjectStore {
  return {
    async read(key) {
      try {
        const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return await response.Body?.transformToByteArray();
      } catch (error) {
        if (error instanceof S3ServiceException && error.name === "NoSuchKey") return undefined;
        throw error;
      }
    },
    async putIfAbsent(key, bytes, mediaType) {
      try {
        await client.send(new PutObjectCommand({
          Bucket: bucket, Key: key, Body: bytes, ContentType: mediaType, IfNoneMatch: "*",
        }));
      } catch (error) {
        if (!(error instanceof S3ServiceException && error.$metadata.httpStatusCode === 412)) throw error;
      }
    },
  };
}

export async function registerVersion(
  directory: string,
  attemptId: string,
  versionNo: number,
  storage: ObjectStore,
  pool: Pool,
) {
  const [attempt] = (await pool.query<{ game_id: string; status: string }>(
    `select t.game_id, a.status from generation_attempts a
     join generation_tasks t on t.id = a.task_id where a.id = $1`,
    [attemptId],
  )).rows;
  if (!attempt || !["running", "succeeded"].includes(attempt.status)) {
    throw new Error("The generation attempt is unavailable for this version.");
  }

  const { manifest, manifestObjectKey, manifestHash } = await uploadVersion(directory, storage, attempt.game_id);
  await pool.query(
    `insert into game_versions (
       id, game_id, attempt_id, version_no, manifest_object_key, manifest_sha256,
       resource_index, runtime_protocol_version
     ) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (id) do nothing`,
    [manifest.versionId, manifest.gameId, attemptId, versionNo, manifestObjectKey,
      manifestHash, JSON.stringify([manifest.entry, ...manifest.assets]), manifest.runtime.protocolVersion],
  );
  const [registered] = (await pool.query<{ game_id: string; attempt_id: string; version_no: number; manifest_sha256: string }>(
    "select game_id, attempt_id, version_no, manifest_sha256 from game_versions where id = $1",
    [manifest.versionId],
  )).rows;
  if (registered?.game_id !== manifest.gameId || registered.attempt_id !== attemptId ||
      registered.version_no !== versionNo || registered.manifest_sha256 !== manifestHash) {
    throw new Error("The version is already registered with different metadata.");
  }
  return { manifestObjectKey, manifestHash };
}

export async function uploadVersion(directory: string, storage: ObjectStore, gameId: string) {
  const manifestBytes = await readFile(join(directory, "manifest.json"));
  const manifest = manifestSchema.parse(JSON.parse(manifestBytes.toString("utf8")));
  if (manifest.gameId !== gameId) throw new Error("Manifest game does not match the attempt.");
  const prefix = `games/${manifest.gameId}/versions/${manifest.versionId}`;
  const manifestHash = hash(manifestBytes);
  const files = [
    manifest.entry,
    ...manifest.assets,
    { path: "manifest.json", mediaType: "application/json", bytes: manifestBytes.length, sha256: manifestHash },
  ];
  const payloads = await Promise.all(files.map(async (metadata) => {
    const bytes = metadata.path === "manifest.json" ? manifestBytes : await readFile(join(directory, metadata.path));
    if (!matches(bytes, metadata)) throw new Error(`Invalid local artifact at ${metadata.path}.`);
    return { metadata, bytes };
  }));

  for (const { metadata, bytes } of payloads) {
    const key = `${prefix}/${metadata.path}`;
    let stored = await storage.read(key);
    if (!stored) {
      await storage.putIfAbsent(key, bytes, metadata.mediaType);
      stored = await storage.read(key);
    }
    if (!stored || !matches(stored, metadata)) {
      throw new Error(`Object integrity verification failed for ${metadata.path}.`);
    }
  }

  return { manifest, manifestObjectKey: `${prefix}/manifest.json`, manifestHash };
}
