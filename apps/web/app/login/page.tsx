import Link from "next/link";
import { loginReturnPath } from "../../src/auth/return-path";
import { LoginForm } from "./form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  return (
    <main>
      <h1>登录 Supernova</h1>
      <LoginForm next={loginReturnPath(next)} />
      <p><Link href="/forgot-password">忘记密码</Link></p>
      <Link href="/register">注册</Link>
    </main>
  );
}
