"use server";

import { verify } from "@node-rs/argon2";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { loginReturnPath } from "../../src/auth/return-path";
import { endSession, startSession } from "../../src/auth/session";
import { db } from "../../src/db";
import { passwordCredentials, users } from "../../src/db/schema";

const credentials = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(128),
});

export async function login(_previous: string, form: FormData): Promise<string> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return "邮箱或密码错误。";

  const [account] = await db.select({ id: users.id, passwordHash: passwordCredentials.passwordHash })
    .from(users)
    .innerJoin(passwordCredentials, eq(passwordCredentials.userId, users.id))
    .where(eq(users.email, parsed.data.email));
  if (!account || !(await verify(account.passwordHash, parsed.data.password))) {
    return "邮箱或密码错误。";
  }

  if (!(await startSession(account.id, account.passwordHash))) {
    return "邮箱或密码错误。";
  }
  redirect(loginReturnPath(form.get("next")));
}

export async function logout() {
  await endSession();
  redirect("/");
}
