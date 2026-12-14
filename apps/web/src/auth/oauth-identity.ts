import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { oauthIdentities, users } from "../db/schema";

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
