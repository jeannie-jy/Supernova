"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { loginReturnPath } from "../auth/return-path";
import { requireUser } from "../auth/session";
import { db } from "../db";
import { gameFavorites, games } from "../db/schema";
import { publishedGameCondition } from "./catalog";

export async function setGameFavorite(gameId: string, returnTo: string, form: FormData) {
  const user = await requireUser(loginReturnPath(returnTo));
  const action = form.get("favorite");
  if (!z.uuid().safeParse(gameId).success || (action !== "add" && action !== "remove")) return;

  if (action === "add") {
    await db.transaction(async (tx) => {
      const [game] = await tx.select({ id: games.id }).from(games)
        .where(and(eq(games.id, gameId), publishedGameCondition)).for("share");
      if (game) await tx.insert(gameFavorites).values({ gameId, userId: user.id }).onConflictDoNothing();
    });
  } else {
    await db.delete(gameFavorites).where(and(eq(gameFavorites.gameId, gameId), eq(gameFavorites.userId, user.id)));
  }

  revalidatePath("/");
  revalidatePath(`/games/${gameId}`);
  revalidatePath("/favorites");
}
