import Link from "next/link";
import { loginReturnPath } from "../../src/auth/return-path";
import { LoginForm } from "./form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; oauth?: string }>;
}) {
  const { next, oauth } = await searchParams;
  const returnTo = loginReturnPath(next);
  return (
    <main>
      <h1>登录 Supernova</h1>
      <LoginForm next={returnTo} />
      {process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && (
        <p><a href={`/auth/oauth/google/start?next=${encodeURIComponent(returnTo)}`}>使用 Google 继续</a></p>
      )}
      {process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET && (
        <p><a href={`/auth/oauth/github/start?next=${encodeURIComponent(returnTo)}`}>使用 GitHub 继续</a></p>
      )}
      {oauth && <p role="alert">{oauth === "conflict"
        ? "此邮箱关联现有账号，请使用已有方式登录，再到账号设置绑定。"
        : "第三方登录未完成，请重试。"}</p>}
      <p><Link href="/forgot-password">忘记密码</Link></p>
      <Link href="/register">注册</Link>
    </main>
  );
}
