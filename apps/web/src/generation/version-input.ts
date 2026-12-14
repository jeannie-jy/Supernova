import { and, eq, inArray, ne } from "drizzle-orm";
import type { z } from "zod";
import { db } from "../db";
import { games, gameVersions, generationAttempts, generationDrafts, generationTasks, uploads } from "../db/schema";
import { generationInputSchema } from "./submit";

export const versionInputSchema = generationInputSchema.omit({ idempotencyKey: true });

export async function versionInput(userId: string, gameId: string, versionId: string) {
  const [row] = await db.select({
    original: generationTasks.inputSnapshot, draft: generationDrafts.inputSnapshot,
  }).from(gameVersions)
    .innerJoin(games, eq(games.id, gameVersions.gameId))
    .innerJoin(generationAttempts, eq(generationAttempts.id, gameVersions.attemptId))
    .innerJoin(generationTasks, eq(generationTasks.id, generationAttempts.taskId))
    .leftJoin(generationDrafts, eq(generationDrafts.versionId, gameVersions.id))
    .where(and(eq(games.id, gameId), eq(gameVersions.id, versionId), eq(games.ownerId, userId), ne(games.visibility, "restricted")));
  if (!row) return undefined;
  const original = versionInputSchema.safeParse(row.original).data;
  const draft = versionInputSchema.safeParse(row.draft).data ?? original;
  if (!original || !draft) return undefined;
  const refs = draft.attachments.map(({ id }) => id);
  const records = refs.length ? await db.select({ id: uploads.id, name: uploads.filename })
    .from(uploads).where(and(eq(uploads.userId, userId), eq(uploads.status, "ready"), inArray(uploads.id, refs))) : [];
  const names = new Map(records.map(({ id, name }) => [id, name]));
  return {
    original,
    draft: { idea: draft.idea, attachments: draft.attachments.map((ref) => ({ ...ref, name: names.get(ref.id) })) },
  };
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
