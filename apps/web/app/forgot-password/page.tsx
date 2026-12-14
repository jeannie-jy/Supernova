import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AuthLayout } from "../../src/ui/auth-layout";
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
    <AuthLayout title="忘记密码" description="输入注册邮箱以申请密码重置链接。">
      {sent === "1" ? (
        <p className="notice" role="status">如果该邮箱关联密码账号，请查收重置邮件。</p>
      ) : (
        <form className="stack" action={requestReset}>
          <label className="field">邮箱<input name="email" type="email" autoComplete="email" required /></label>
          <button className="btn-primary" type="submit">发送重置邮件</button>
        </form>
      )}
      <Link href="/login">返回登录</Link>
    </AuthLayout>
  );
}
