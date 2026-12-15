import { and, eq, inArray, ne } from "drizzle-orm";
import { generationDraftInputSchema, generationSnapshotSchema } from "@supernova/shared";
import type { z } from "zod";
import { db } from "../db";
import { games, gameVersions, generationAttempts, generationDrafts, generationTasks, uploads } from "../db/schema";

export const versionInputSchema = generationDraftInputSchema;

export async function versionInput(userId: string, gameId: string, versionId: string) {
  const [row] = await db.select({
    original: generationTasks.inputSnapshot, draft: generationDrafts.inputSnapshot,
    mode: gameVersions.generationMode, protocolVersion: gameVersions.runtimeProtocolVersion,
  }).from(gameVersions)
    .innerJoin(games, eq(games.id, gameVersions.gameId))
    .innerJoin(generationAttempts, eq(generationAttempts.id, gameVersions.attemptId))
    .innerJoin(generationTasks, eq(generationTasks.id, generationAttempts.taskId))
    .leftJoin(generationDrafts, eq(generationDrafts.versionId, gameVersions.id))
    .where(and(eq(games.id, gameId), eq(gameVersions.id, versionId), eq(games.ownerId, userId), ne(games.visibility, "restricted")));
  if (!row) return undefined;
  const original = generationSnapshotSchema.safeParse(row.original).data;
  if (!original || original.mode !== row.mode || original.protocolVersion !== row.protocolVersion) return undefined;
  const draft = versionInputSchema.safeParse(row.draft).data ?? original;
  const [namedDraft, namedOriginal] = await Promise.all([nameAttachments(userId, draft), nameAttachments(userId, original)]);
  return { original, draft: namedDraft, originalDraft: namedOriginal };
}

async function nameAttachments(userId: string, input: z.infer<typeof versionInputSchema>) {
  const refs = input.attachments.map(({ id }) => id);
  const records = refs.length ? await db.select({ id: uploads.id, name: uploads.filename })
    .from(uploads).where(and(eq(uploads.userId, userId), eq(uploads.status, "ready"), inArray(uploads.id, refs))) : [];
  const names = new Map(records.map(({ id, name }) => [id, name]));
  return { mode: input.mode, idea: input.idea, attachments: input.attachments.map((ref) => ({ ...ref, name: names.get(ref.id) })) };
}

export async function taskInput(userId: string, taskId: string) {
  const [row] = await db.select({ game: generationTasks.gameId, input: generationTasks.inputSnapshot })
    .from(generationTasks).innerJoin(games, eq(games.id, generationTasks.gameId))
    .where(and(eq(generationTasks.id, taskId), eq(generationTasks.submittedBy, userId),
      eq(games.ownerId, userId), ne(games.visibility, "restricted")));
  const input = row && generationSnapshotSchema.safeParse(row.input).data;
  return input ? { game: row.game, version: undefined, draft: await nameAttachments(userId, input) } : undefined;
}

export async function saveVersionDraft(userId: string, gameId: string, versionId: string, input: z.infer<typeof versionInputSchema>) {
  return db.transaction(async (tx) => {
    const [version] = await tx.select({ id: gameVersions.id }).from(gameVersions)
      .innerJoin(games, eq(games.id, gameVersions.gameId))
      .where(and(eq(games.id, gameId), eq(gameVersions.id, versionId), eq(games.ownerId, userId), ne(games.visibility, "restricted")))
      .for("share", { of: games });
    if (!version) return "missing";
    if (input.attachments.length) {
      const records = await tx.select({ id: uploads.id }).from(uploads).where(and(
        eq(uploads.userId, userId), eq(uploads.status, "ready"), inArray(uploads.id, input.attachments.map(({ id }) => id)),
      )).for("share");
      if (records.length !== input.attachments.length) return "invalid_attachments";
    }
    await tx.insert(generationDrafts).values({ versionId, inputSnapshot: input }).onConflictDoUpdate({
      target: generationDrafts.versionId, set: { inputSnapshot: input, updatedAt: new Date() },
    });
    return "saved";
  });
}
