import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "../db";
import { sessions, users } from "../db/schema";

const cookieName = "supernova_session";
const sessionDurationMs = 7 * 24 * 60 * 60 * 1_000;

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function startSession(userId: string) {
  const cookieStore = await cookies();
  const previous = cookieStore.get(cookieName)?.value;
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionDurationMs);

  await db.transaction(async (tx) => {
    if (previous) {
      await tx.update(sessions).set({ revokedAt: new Date() })
        .where(and(eq(sessions.tokenHash, hashToken(previous)), isNull(sessions.revokedAt)));
    }
    await tx.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt });
  });
  cookieStore.set(cookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && process.env.SESSION_COOKIE_SECURE !== "false",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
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

export async function requireUser(returnTo: string) {
  const token = (await cookies()).get(cookieName)?.value;
  if (token) {
    const [user] = await db.select({
      id: users.id,
      displayName: users.displayName,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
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
  redirect(`/login?next=${encodeURIComponent(returnTo)}`);
}
