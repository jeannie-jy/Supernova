import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "../db";
import { emailTokens, users } from "../db/schema";
import { sendAccountMail } from "./mail";

const purpose = "verify-email";
const resendDelay = 60_000;
const tokenLifetime = 24 * 60 * 60 * 1_000;

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function sendVerification(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const email = await db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!user?.email || user.emailVerifiedAt) return null;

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
      expiresAt: new Date(now.getTime() + tokenLifetime),
    });
    return user.email;
  });

  if (!email) return false;
  await sendAccountMail(email, "验证 Supernova 邮箱", `/verify-email?token=${token}`);
  return true;
}

export async function completeVerification(token: string) {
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

    await tx.update(users).set({ emailVerifiedAt: now }).where(and(
      eq(users.id, consumed.userId),
      isNull(users.emailVerifiedAt),
    ));
    return true;
  });
}
