import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { GetObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import { generationProtocolSchema, legacyCoverKey, versionScreenshotKey } from "@supernova/shared";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { currentUser } from "../auth/session";
import { db } from "../db";
import { gamePlays, games, gameVersions, playLaunches } from "../db/schema";

const lifetimeSeconds = 90;
const start = z.object({ gameId: z.uuid(), versionId: z.uuid().optional() });
const ticketData = z.object({
  gameId: z.uuid(),
  versionId: z.uuid(),
  viewer: z.uuid().nullable(),
  playSession: z.uuid().optional(),
  launchId: z.uuid().optional(),
  expires: z.int().positive(),
});
type Ticket = z.infer<typeof ticketData>;

export const artifactHeaders = { "Cache-Control": "private, no-store" };

function sign(data: string) {
  const secret = process.env.RUNTIME_TICKET_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error("RUNTIME_TICKET_SECRET must be at least 32 bytes.");
  return createHmac("sha256", secret).update(data).digest();
}

function parseTicket(ticket: string) {
  const [body, signature, extra] = ticket.split(".");
  if (!body || !signature || extra !== undefined) return undefined;
  const hash = sign(body);
  const actual = Buffer.from(signature, "base64url");
  if (signature !== actual.toString("base64url") || actual.length !== hash.length ||
    !timingSafeEqual(hash, actual)) return undefined;

  const parsed = ticketData.safeParse(JSON.parse(Buffer.from(body, "base64url").toString()));
  return parsed.success && parsed.data.expires > Date.now() ? parsed.data : undefined;
}

async function authorizedVersion(gameId: string, versionId?: string, viewer?: string) {
  if (viewer && !versionId) return undefined;
  const [version] = await db.select({
    id: gameVersions.id,
    protocolVersion: gameVersions.runtimeProtocolVersion,
    manifestKey: gameVersions.manifestObjectKey,
    manifestSha256: gameVersions.manifestSha256,
    resources: gameVersions.resourceIndex,
    attemptId: gameVersions.attemptId,
    verification: gameVersions.verification,
  }).from(games).innerJoin(
    gameVersions,
    and(eq(gameVersions.gameId, games.id), versionId
      ? eq(gameVersions.id, versionId)
      : eq(gameVersions.id, games.currentPublishedVersionId)),
  ).where(and(
    eq(games.id, gameId),
    viewer
      ? eq(games.ownerId, viewer)
      : and(eq(games.visibility, "published"), eq(gameVersions.id, games.currentPublishedVersionId)),
  ));
  return version && generationProtocolSchema.safeParse(version.protocolVersion).success ? version : undefined;
}

async function signObjects(keys: string[], expiresIn = lifetimeSeconds) {
  const { S3_PUBLIC_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env;
  if (!S3_PUBLIC_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    throw new Error("Object storage signing configuration is incomplete.");
  }

  const client = new S3Client({
    endpoint: S3_PUBLIC_ENDPOINT,
    forcePathStyle: true,
    region: process.env.S3_REGION ?? "us-east-1",
    credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
  });
  try {
    return await Promise.all(keys.map((key) => getSignedUrl(
      client, new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }), { expiresIn },
    )));
  } finally {
    client.destroy();
  }
}

export async function startArtifactAccess(gameId: string, versionId?: string, playSession?: string | null) {
  if (!start.safeParse({ gameId, versionId }).success) return undefined;
  const user = versionId ? await currentUser() : undefined;
  if (versionId && !user) return undefined;
  const version = await authorizedVersion(gameId, versionId, user?.id);
  if (!version) return undefined;

  const ticket: Ticket = {
    gameId, versionId: version.id, viewer: user?.id ?? null,
    playSession: versionId ? undefined : z.uuid().safeParse(playSession).data ?? randomUUID(),
    launchId: randomUUID(),
    expires: Date.now() + lifetimeSeconds * 1_000,
  };
  const body = Buffer.from(JSON.stringify(ticket)).toString("base64url");
  const [manifestUrl] = await signObjects([version.manifestKey]);
  await db.insert(playLaunches).values({
    id: ticket.launchId!, gameId, versionId: version.id, sessionId: ticket.playSession,
  });
  return {
    gameId, versionId: version.id, protocolVersion: version.protocolVersion,
    playSession: ticket.playSession,
    manifestUrl, manifestSha256: version.manifestSha256,
    ticket: `${body}.${sign(body).toString("base64url")}`,
  };
}

export async function recordPublicPlay(gameId: string, input: unknown) {
  const request = z.object({
    ticket: z.string().max(1_024),
    failure: z.enum(["load", "expired", "asset", "unavailable"]).optional(),
    stage: z.enum(["manifest", "resources", "runtime"]).optional(),
  }).safeParse(input);
  if (!request.success) return false;
  const ticket = parseTicket(request.data.ticket);
  if (!ticket?.playSession || ticket.viewer || ticket.gameId !== gameId) return false;
  const sessionId = ticket.playSession;
  if (request.data.failure) {
    if (!ticket.launchId) return false;
    await db.update(playLaunches).set({ outcome: request.data.failure, stage: request.data.stage, finishedAt: new Date() })
      .where(and(eq(playLaunches.id, ticket.launchId), isNull(playLaunches.finishedAt)));
    return true;
  }

  return db.transaction(async (tx) => {
    const [game] = await tx.select({ id: games.id }).from(games).where(and(
      eq(games.id, gameId),
      eq(games.visibility, "published"),
      eq(games.currentPublishedVersionId, ticket.versionId),
    )).for("share");
    if (!game) return false;

    await tx.insert(gamePlays).values({ gameId, sessionId }).onConflictDoNothing();
    if (ticket.launchId) await tx.update(playLaunches).set({ outcome: "ready", finishedAt: new Date() })
      .where(and(eq(playLaunches.id, ticket.launchId), isNull(playLaunches.finishedAt)));
    return true;
  });
}

const exchange = z.object({
  ticket: z.string().max(1_024),
  paths: z.array(z.string().min(1).max(512)).min(1).max(101),
});
const savedResources = z.array(z.object({ path: z.string() }));

const coverProof = z.object({ screenshotSha256: z.string().regex(/^[a-f0-9]{64}$/) });
const pngSignature = Buffer.from("89504e470d0a1a0a", "hex");
const maxCoverBytes = 3_000_000;

export async function gameCoverResponse(gameId: string, versionId: string, viewer?: string) {
  const missing = () => new Response(null, { status: 404, headers: artifactHeaders });
  if (!start.safeParse({ gameId, versionId }).success) return missing();
  const version = await authorizedVersion(gameId, versionId, viewer);
  if (!version) return missing();
  const proof = coverProof.safeParse(version.verification).data;
  const key = proof ? versionScreenshotKey(version.attemptId, proof.screenshotSha256) : legacyCoverKey(gameId, versionId);
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    throw new Error("Object storage configuration is incomplete.");
  }
  const client = new S3Client({
    endpoint: S3_ENDPOINT, forcePathStyle: true, region: process.env.S3_REGION ?? "us-east-1",
    credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
  });
  try {
    const object = await client.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: key, Range: `bytes=0-${maxCoverBytes}` }));
    const bytes = await object.Body?.transformToByteArray();
    if (!bytes || bytes.length > maxCoverBytes || !Buffer.from(bytes.subarray(0, 8)).equals(pngSignature) ||
        (proof && createHash("sha256").update(bytes).digest("hex") !== proof.screenshotSha256)) return missing();
    return new Response(Uint8Array.from(bytes), {
      headers: { ...artifactHeaders, "Content-Type": "image/png", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    if (error instanceof S3ServiceException && error.name === "NoSuchKey") return missing();
    throw error;
  } finally {
    client.destroy();
  }
}

export async function exchangeArtifactAccess(input: unknown) {
  const request = exchange.safeParse(input);
  if (!request.success) return undefined;
  const ticket = parseTicket(request.data.ticket);
  if (!ticket) return undefined;
  if (ticket.viewer && (await currentUser())?.id !== ticket.viewer) return undefined;

  const version = await authorizedVersion(ticket.gameId, ticket.versionId, ticket.viewer ?? undefined);
  if (!version) return undefined;
  const resources = savedResources.parse(version.resources);
  const registered = new Set(resources.map((resource) => resource.path));
  const paths = [...new Set(request.data.paths)];
  if (paths.some((path) => !registered.has(path))) return undefined;

  const remainingSeconds = Math.floor((ticket.expires - Date.now()) / 1_000);
  if (remainingSeconds < 1) return undefined;
  const prefix = `games/${ticket.gameId}/versions/${ticket.versionId}/`;
  const urls = await signObjects(paths.map((path) => prefix + path), remainingSeconds);
  return { resources: paths.map((path, index) => ({ path, url: urls[index] })) };
}
