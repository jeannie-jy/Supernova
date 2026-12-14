import { createHash, randomBytes } from "node:crypto";
import { verify } from "@node-rs/argon2";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "../db";
import { adminLoginAttempts, adminSessions } from "../db/schema";

const cookieName = "supernova_admin";
const durationMs = 8 * 60 * 60 * 1000;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export async function currentAdmin() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token || !process.env.ADMIN_PASSWORD_HASH) return undefined;
  const [session] = await db.select({ id: adminSessions.tokenHash }).from(adminSessions)
    .where(and(eq(adminSessions.tokenHash, digest(token)), gt(adminSessions.expiresAt, new Date()), isNull(adminSessions.revokedAt)));
  return session;
}

export async function requireAdmin() {
  const session = await currentAdmin();
  if (!session) redirect("/admin");
  return session;
}

export async function startAdminSession(password: unknown) {
  const hash = process.env.ADMIN_PASSWORD_HASH;
  if (!hash || typeof password !== "string" || password.length < 1 || password.length > 512) return "invalid";
  const now = new Date();
  const cutoff = new Date(now.getTime() - 60_000);
  const { count } = adminLoginAttempts;
  const window = adminLoginAttempts.windowStartedAt;
  const [reserved] = await db.insert(adminLoginAttempts).values({ id: 1, count: 1, windowStartedAt: now })
    .onConflictDoUpdate({
      target: adminLoginAttempts.id,
      set: {
        count: sql`case when ${window} <= ${cutoff.toISOString()}::timestamptz then 1 else ${count} + 1 end`,
        windowStartedAt: sql`case when ${window} <= ${cutoff.toISOString()}::timestamptz then now() else ${window} end`,
      },
      setWhere: sql`${window} <= ${cutoff.toISOString()}::timestamptz or ${count} < 10`,
    }).returning({ id: adminLoginAttempts.id });
  if (!reserved) return "limited";
  if (!await verify(hash, password).catch(() => false)) return "invalid";
  await endAdminSession();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + durationMs);
  await db.insert(adminSessions).values({ tokenHash: digest(token), expiresAt });
  (await cookies()).set(cookieName, token, {
    httpOnly: true, sameSite: "strict", path: "/admin", expires: expiresAt,
    secure: process.env.NODE_ENV === "production" && process.env.SESSION_COOKIE_SECURE !== "false",
  });
  return "ok";
}

export async function endAdminSession() {
  const store = await cookies();
  const token = store.get(cookieName)?.value;
  if (token) await db.update(adminSessions).set({ revokedAt: new Date() })
    .where(and(eq(adminSessions.tokenHash, digest(token)), isNull(adminSessions.revokedAt)));
  store.set(cookieName, "", { path: "/admin", maxAge: 0 });
}
