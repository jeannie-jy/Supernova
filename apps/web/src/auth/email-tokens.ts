import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "../db";
import { emailTokens, users } from "../db/schema";
const resendDelay = 60_000;
type Purpose = "verify-email" | "reset-password";
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function issueEmailToken(userId: string, purpose: Purpose, lifetimeMs: number) {
  const token = randomBytes(32).toString("base64url");
  const email = await db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!user?.email || (purpose === "verify-email" && user.emailVerifiedAt)) return null;
    const now = new Date();

    const [recent] = await tx.select({ hash: emailTokens.tokenHash }).from(emailTokens)
      .where(and(
        eq(emailTokens.userId, userId),
        eq(emailTokens.purpose, purpose),
        gt(emailTokens.createdAt, new Date(now.getTime() - resendDelay)),
      )).limit(1);
    if (recent) return null;

    await tx.update(emailTokens).set({ consumedAt: now }).where(and(
      eq(emailTokens.userId, userId),
      eq(emailTokens.purpose, purpose),
      isNull(emailTokens.consumedAt),
    ));
    await tx.insert(emailTokens).values({
      tokenHash: digest(token),
      userId,
      purpose,
      createdAt: now,
      expiresAt: new Date(now.getTime() + lifetimeMs),
    });
    return user.email;
  });

  return email ? { email, token } : null;
}

export async function consumeEmailToken(
  token: string,
  purpose: Purpose,
  apply: (tx: Transaction, userId: string, now: Date) => Promise<void>,
) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const match = and(eq(emailTokens.tokenHash, digest(token)), eq(emailTokens.purpose, purpose));

  return db.transaction(async (tx) => {
    const [record] = await tx.select({ userId: emailTokens.userId }).from(emailTokens).where(match);
    if (!record) return false;

    await tx.select({ id: users.id }).from(users).where(eq(users.id, record.userId)).for("update");
    const now = new Date();
    const [consumed] = await tx.update(emailTokens).set({ consumedAt: now }).where(and(
      match,
      gt(emailTokens.expiresAt, now),
      isNull(emailTokens.consumedAt),
    )).returning({ userId: emailTokens.userId });
    if (!consumed) return false;

    await apply(tx, consumed.userId, now);
    return true;
  });
}
