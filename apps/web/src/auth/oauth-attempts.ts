import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "../db";
import { oauthAttempts } from "../db/schema";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const oauthAttemptSeconds = 600;

export async function createOAuthAttempt(
  provider: string,
  returnTo: string,
  verifier: string,
  nonce: string,
  bindingSessionHash?: string,
) {
  const state = randomBytes(32).toString("base64url");
  const browser = randomBytes(32).toString("base64url");
  await db.insert(oauthAttempts).values({
    stateHash: digest(state),
    browserHash: digest(browser),
    provider,
    returnTo,
    verifier,
    nonce,
    bindingSessionHash,
    expiresAt: new Date(Date.now() + oauthAttemptSeconds * 1_000),
  });
  return { state, browser };
}

export async function consumeOAuthAttempt(provider: string, state: string, browser: string) {
  const now = new Date();
  const [attempt] = await db.update(oauthAttempts).set({ consumedAt: now }).where(and(
    eq(oauthAttempts.provider, provider),
    eq(oauthAttempts.stateHash, digest(state)),
    eq(oauthAttempts.browserHash, digest(browser)),
    gt(oauthAttempts.expiresAt, now),
    isNull(oauthAttempts.consumedAt),
  )).returning();
  return attempt;
}
