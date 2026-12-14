import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { sendPasswordReset } from "../../src/auth/password-reset";

const emailAddress = z.string().trim().toLowerCase().max(254).pipe(z.email());

async function requestReset(form: FormData) {
  "use server";
  const email = emailAddress.safeParse(form.get("email"));
  if (email.success) {
    try {
      await sendPasswordReset(email.data);
    } catch {
      console.error("Password reset email could not be sent.");
    }
  }
  redirect("/forgot-password?sent=1");
}

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string }>;
}) {
  const { sent } = await searchParams;
  return (
    <main>
      <h1>忘记密码</h1>
      {sent === "1" ? (
        <p role="status">如果该邮箱关联密码账号，请查收重置邮件。</p>
      ) : (
        <form action={requestReset}>
          <label htmlFor="email">邮箱</label>{" "}
          <input id="email" name="email" type="email" autoComplete="email" required />{" "}
          <button type="submit">发送重置邮件</button>
        </form>
      )}
      <Link href="/login">返回登录</Link>
    </main>
  );
}
