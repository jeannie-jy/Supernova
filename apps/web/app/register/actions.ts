"use server";

import { hash } from "@node-rs/argon2";
import { z } from "zod";
import { sendVerification } from "../../src/auth/email-verification";
import { db } from "../../src/db";
import { passwordCredentials, users } from "../../src/db/schema";

const registration = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(12).max(128),
});

export type RegistrationState = { status: "idle" | "error" | "success"; message: string };

export async function register(
  _previous: RegistrationState,
  form: FormData,
): Promise<RegistrationState> {
  const parsed = registration.safeParse({
    email: form.get("email"),
    password: form.get("password"),
  });

  if (!parsed.success) {
    return { status: "error", message: "请输入有效邮箱和 12 至 128 个字符的密码。" };
  }

  const { email, password } = parsed.data;

  try {
    const passwordHash = await hash(password);
    const userId = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ email, displayName: email.split("@")[0] })
        .returning({ id: users.id });
      await tx.insert(passwordCredentials).values({ userId: user.id, passwordHash });
      return user.id;
    });
    try {
      await sendVerification(userId);
      return { status: "success", message: "账号已创建。请查收验证邮件。" };
    } catch {
      return { status: "success", message: "账号已创建。邮件发送失败，请登录后重新发送。" };
    }
  } catch (error) {
    const cause = error instanceof Error && error.cause ? error.cause : error;
    if (
      typeof cause === "object" &&
      cause !== null &&
      "code" in cause &&
      cause.code === "23505" &&
      "constraint" in cause &&
      cause.constraint === "users_email_unique"
    ) {
      return { status: "error", message: "此邮箱已注册。" };
    }
    console.error("Registration database operation failed.");
    return { status: "error", message: "暂时无法注册，请稍后重试。" };
  }
}
