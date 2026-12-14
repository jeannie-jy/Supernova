import { and, eq, isNull } from "drizzle-orm";
import { users } from "../db/schema";
import { consumeEmailToken, issueEmailToken } from "./email-tokens";
import { sendAccountMail } from "./mail";

const purpose = "verify-email";

export async function sendVerification(userId: string) {
  const issued = await issueEmailToken(userId, purpose, 24 * 60 * 60 * 1_000);
  if (!issued) return false;
  await sendAccountMail(issued.email, "验证 Supernova 邮箱", `/verify-email?token=${issued.token}`);
  return true;
}

export async function completeVerification(token: string) {
  return consumeEmailToken(token, purpose, async (tx, userId, now) => {
    await tx.update(users).set({ emailVerifiedAt: now }).where(and(
      eq(users.id, userId),
      isNull(users.emailVerifiedAt),
    ));
  });
}
