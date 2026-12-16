import { createHash, randomUUID } from "node:crypto";
import { and, count, eq, gte, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { z } from "zod";
import { currentUser } from "../auth/session";
import { db } from "../db";
import { gameReports, games } from "../db/schema";

export const reportReasons = {
  unsafe: "不安全内容",
  broken: "游戏异常",
  other: "其他",
};
const reportInput = z.object({
  reason: z.enum(["unsafe", "broken", "other"]),
  description: z.string().trim().max(500),
});

export async function reportGame(gameId: string, versionId: string, input: unknown) {
  const report = reportInput.safeParse(input);
  if (!report.success) return "invalid";
  const user = await currentUser();
  const store = await cookies();
  const cookie = "supernova_reporter_site";
  const visitor = z.uuid().safeParse(store.get(cookie)?.value).data;
  const previousVisitor = z.uuid().safeParse(store.get("supernova_reporter")?.value).data;
  const reporter = user ? "user:" + user.id : "visitor:" + (visitor ?? previousVisitor ?? randomUUID());
  if (!user && !visitor) store.set(cookie, reporter.slice(8), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: 30 * 86400,
    secure: process.env.NODE_ENV === "production" && process.env.SESSION_COOKIE_SECURE !== "false",
  });
  const key = createHash("sha256").update(reporter).digest("hex");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 40821))`);
    const [game] = await tx.select({ id: games.id }).from(games).where(and(
      eq(games.id, gameId), eq(games.visibility, "published"), eq(games.currentPublishedVersionId, versionId),
    )).for("share");
    if (!game) return "unavailable";
    const [usage] = await tx.select({ total: count() }).from(gameReports).where(and(
      eq(gameReports.reporterKey, key), gte(gameReports.createdAt, new Date(Date.now() - 3600_000)),
    ));
    if (usage.total >= 5) return "limited";
    const [created] = await tx.insert(gameReports).values({
      gameId, versionId, reporterKey: key, ...report.data,
    }).onConflictDoNothing().returning({ id: gameReports.id });
    return created ? "sent" : "duplicate";
  });
}
