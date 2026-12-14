import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { oauthIdentities, sessions, users } from "../db/schema";

export async function bindOAuthIdentity(provider: string, subject: string, sessionHash: string) {
  return db.transaction(async (tx) => {
    const [session] = await tx.select({ userId: sessions.userId }).from(sessions).where(and(
      eq(sessions.tokenHash, sessionHash),
      gt(sessions.expiresAt, new Date()),
      isNull(sessions.revokedAt),
    )).for("update");
    if (!session) return false;

    const [inserted] = await tx.insert(oauthIdentities)
      .values({ provider, subject, userId: session.userId })
      .onConflictDoNothing()
      .returning({ userId: oauthIdentities.userId });
    if (inserted) return true;

    const [existing] = await tx.select({ userId: oauthIdentities.userId }).from(oauthIdentities)
      .where(and(eq(oauthIdentities.provider, provider), eq(oauthIdentities.subject, subject)));
    return existing?.userId === session.userId;
  });
}

export async function resolveOAuthUser(
  provider: string,
  subject: string,
  profile: { email: string | null; name: string; avatarUrl?: string },
) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${provider + ":" + subject}, 0))`);
    const [identity] = await tx.select({ userId: oauthIdentities.userId }).from(oauthIdentities)
      .where(and(eq(oauthIdentities.provider, provider), eq(oauthIdentities.subject, subject)));
    if (identity) return identity.userId;

    const [user] = await tx.insert(users).values({
      email: profile.email,
      displayName: profile.name,
      avatarUrl: profile.avatarUrl,
      emailVerifiedAt: profile.email ? new Date() : null,
    }).onConflictDoNothing({ target: users.email }).returning({ id: users.id });
    if (!user) return null;

    await tx.insert(oauthIdentities).values({ provider, subject, userId: user.id });
    return user.id;
  });
}
