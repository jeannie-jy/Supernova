import type { Metadata } from "next";
import Link from "next/link";
import { AuthLayout } from "../../src/ui/auth-layout";
import { verifyEmail } from "./actions";

export const metadata: Metadata = { referrer: "no-referrer" };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; status?: string }>;
}) {
  const { token, status } = await searchParams;

  return (
    <AuthLayout title="验证邮箱" description="确认后即可使用此邮箱账号创建游戏。">
      {typeof token === "string" ? (
        <form className="stack" action={verifyEmail}>
          <input type="hidden" name="token" value={token} />
          <button className="btn-primary" type="submit">确认验证</button>
        </form>
      ) : (
        <>
          <p className="notice" role="status">{status === "verified" ? "邮箱验证成功。" : "验证链接无效或已过期。"}</p>
          <Link href="/create">前往 Create</Link>
        </>
      )}
    </AuthLayout>
  );
}
