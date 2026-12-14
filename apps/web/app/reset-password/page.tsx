import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthLayout } from "../../src/ui/auth-layout";
import { resetPassword } from "../../src/auth/password-reset";

export const metadata: Metadata = { referrer: "no-referrer" };

async function updatePassword(token: string, form: FormData) {
  "use server";
  const password = form.get("password");
  if (typeof password !== "string" || password.length < 12 || password.length > 128) {
    redirect(`/reset-password?token=${encodeURIComponent(token)}&status=password`);
  }
  const updated = await resetPassword(token, password);
  redirect(updated ? "/reset-password?status=updated" : "/reset-password?status=invalid");
}

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; status?: string }>;
}) {
  const { token, status } = await searchParams;
  return (
    <AuthLayout title="重置密码" description="为你的 Supernova 账号设置新密码。">
      {typeof token === "string" ? (
        <form className="stack" action={updatePassword.bind(null, token)}>
          <label className="field">新密码<input name="password" type="password" autoComplete="new-password"
            minLength={12} maxLength={128} required /></label>
          <p className="notice">重置后需要重新登录，此账号的其他登录会话也会退出。</p>
          <button className="btn-primary" type="submit">更新密码</button>
          {status === "password" && <p className="notice notice-error" role="alert">请输入 12 至 128 个字符的密码。</p>}
        </form>
      ) : (
        <p className="notice" role="status">{status === "updated" ? "密码已更新。" : "重置链接无效或已过期。"}</p>
      )}
      <p><Link href="/login">返回登录</Link></p>
      {status === "invalid" && <Link href="/forgot-password">重新申请重置邮件</Link>}
    </AuthLayout>
  );
}
