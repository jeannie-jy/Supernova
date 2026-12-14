import Link from "next/link";
import { loginReturnPath } from "../../src/auth/return-path";
import { AuthLayout } from "../../src/ui/auth-layout";
import { LoginForm } from "./form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; oauth?: string }>;
}) {
  const { next, oauth } = await searchParams;
  const returnTo = loginReturnPath(next);
  return (
    <AuthLayout title="登录 Supernova" description="登录后可以创作、点赞并收藏喜欢的游戏。">
      <LoginForm next={returnTo} />
      <div className="auth-providers">
      {process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && (
        <a className="btn" href={`/auth/oauth/google/start?next=${encodeURIComponent(returnTo)}`}>使用 Google 继续</a>
      )}
      {process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET && (
        <a className="btn" href={`/auth/oauth/github/start?next=${encodeURIComponent(returnTo)}`}>使用 GitHub 继续</a>
      )}
      </div>
      {oauth && <p className="notice notice-error" role="alert">{oauth === "conflict"
        ? "此邮箱关联现有账号，请使用已有方式登录，再到账号设置绑定。"
        : "第三方登录未完成，请重试。"}</p>}
      <p className="meta">还没有账号？ <Link href="/register">注册</Link></p>
    </AuthLayout>
  );
}
