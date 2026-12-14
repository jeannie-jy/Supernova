"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "../auth/session";
import { loginReturnPath } from "../auth/return-path";
import { db } from "../db";
import { gameLikes, games } from "../db/schema";
import { publishedGameCondition } from "./catalog";

export async function setGameLike(gameId: string, returnTo: string, form: FormData) {
  const user = await requireUser(loginReturnPath(returnTo));
  const action = form.get("like");
  if (!z.uuid().safeParse(gameId).success || (action !== "add" && action !== "remove")) return;

  await db.transaction(async (tx) => {
    const [game] = await tx.select({ id: games.id }).from(games)
      .where(and(eq(games.id, gameId), publishedGameCondition)).for("share");
    if (!game) return;

    if (action === "add") {
      await tx.insert(gameLikes).values({ gameId, userId: user.id }).onConflictDoNothing();
    } else {
      await tx.delete(gameLikes).where(and(eq(gameLikes.gameId, gameId), eq(gameLikes.userId, user.id)));
    }
  });

  revalidatePath("/");
  revalidatePath(`/games/${gameId}`);
}
