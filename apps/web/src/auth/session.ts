import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "../db";
import { oauthIdentities, passwordCredentials, sessions, users } from "../db/schema";

const cookieName = "supernova_session";
const sessionDurationMs = 7 * 24 * 60 * 60 * 1_000;

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function startSession(userId: string, expectedPasswordHash?: string) {
  const cookieStore = await cookies();
  const previous = cookieStore.get(cookieName)?.value;
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionDurationMs);

  const started = await db.transaction(async (tx) => {
    if (expectedPasswordHash !== undefined) {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
      const [credential] = await tx.select({ hash: passwordCredentials.passwordHash })
        .from(passwordCredentials).where(eq(passwordCredentials.userId, userId));
      if (credential?.hash !== expectedPasswordHash) return false;
    }
    if (previous) {
      await tx.update(sessions).set({ revokedAt: new Date() })
        .where(and(eq(sessions.tokenHash, hashToken(previous)), isNull(sessions.revokedAt)));
    }
    await tx.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt });
    return true;
  });
  if (!started) return false;
  cookieStore.set(cookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && process.env.SESSION_COOKIE_SECURE !== "false",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
  return true;
}

export async function endSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(cookieName)?.value;
  if (token) {
    await db.update(sessions).set({ revokedAt: new Date() })
      .where(and(eq(sessions.tokenHash, hashToken(token)), isNull(sessions.revokedAt)));
  }
  cookieStore.delete(cookieName);
}

export async function currentUser() {
  const token = (await cookies()).get(cookieName)?.value;
  if (token) {
    const [user] = await db.select({
      id: users.id,
      displayName: users.displayName,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      sessionHash: sessions.tokenHash,
      hasOAuthIdentity: sql<boolean>`exists (
        select 1 from ${oauthIdentities} where ${oauthIdentities.userId} = ${users.id}
      )`,
    })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(
        eq(sessions.tokenHash, hashToken(token)),
        gt(sessions.expiresAt, new Date()),
        isNull(sessions.revokedAt),
      ));
    if (user) return user;
  }
  return undefined;
}

export async function requireUser(returnTo: string) {
  const user = await currentUser();
  if (user) return user;
  redirect(`/login?next=${encodeURIComponent(returnTo)}`);
}
