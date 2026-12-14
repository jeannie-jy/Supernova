import type { Metadata } from "next";
import Link from "next/link";
import { verifyEmail } from "./actions";

export const metadata: Metadata = { referrer: "no-referrer" };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; status?: string }>;
}) {
  const { token, status } = await searchParams;

  return (
    <main>
      <h1>验证邮箱</h1>
      {typeof token === "string" ? (
        <form action={verifyEmail}>
          <input type="hidden" name="token" value={token} />
          <button type="submit">确认验证</button>
        </form>
      ) : (
        <>
          <p>{status === "verified" ? "邮箱验证成功。" : "验证链接无效或已过期。"}</p>
          <Link href="/create">前往 Create</Link>
        </>
      )}
    </main>
  );
}
