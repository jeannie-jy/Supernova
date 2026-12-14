import { hash } from "@node-rs/argon2";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { passwordCredentials, sessions, users } from "../db/schema";
import { consumeEmailToken, issueEmailToken } from "./email-tokens";
import { sendAccountMail } from "./mail";

const purpose = "reset-password";

export async function sendPasswordReset(email: string) {
  const [account] = await db.select({ id: users.id }).from(users)
    .innerJoin(passwordCredentials, eq(passwordCredentials.userId, users.id))
    .where(eq(users.email, email));
  if (!account) return;

  const issued = await issueEmailToken(account.id, purpose, 30 * 60 * 1_000);
  if (issued) {
    await sendAccountMail(issued.email, "重置 Supernova 密码", `/reset-password?token=${issued.token}`);
  }
}

export async function resetPassword(token: string, password: string) {
  return consumeEmailToken(token, purpose, async (tx, userId, now) => {
    const passwordHash = await hash(password);
    await tx.update(passwordCredentials).set({ passwordHash })
      .where(eq(passwordCredentials.userId, userId));
    await tx.update(sessions).set({ revokedAt: now })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  });
}
