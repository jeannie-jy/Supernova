import { eq } from "drizzle-orm";
import Link from "next/link";
import { requireUser } from "../../../src/auth/session";
import { db } from "../../../src/db";
import { oauthIdentities } from "../../../src/db/schema";

const results: Record<string, string> = {
  linked: "第三方账号已绑定。",
  conflict: "此第三方账号已绑定，或你已有该提供方的账号。",
  session: "绑定会话已变更。请重新发起绑定。",
  cancelled: "已取消绑定。",
  invalid: "绑定失败，请重新发起绑定。",
};

export default async function AccountSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ oauth?: string }>;
}) {
  const user = await requireUser("/settings/account");
  const { oauth } = await searchParams;
  const identities = await db.select({ provider: oauthIdentities.provider }).from(oauthIdentities)
    .where(eq(oauthIdentities.userId, user.id));
  const providers = [
    { id: "google", label: "Google", enabled: process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET },
    { id: "github", label: "GitHub", enabled: process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET },
  ];

  return (
    <main>
      <h1>账号设置</h1>
      <nav aria-label="账号"><Link href="/favorites">我的收藏</Link></nav>
      {oauth && Object.hasOwn(results, oauth) && <p role="status">{results[oauth]}</p>}
      <ul>
        {providers.map(({ id, label, enabled }) => (
          <li key={id}>
            {identities.some((identity) => identity.provider === id) ? (
              <span>{label} 已绑定</span>
            ) : enabled ? (
              <form action={`/auth/oauth/${id}/start`} method="post">
                <button type="submit">绑定 {label}</button>
              </form>
            ) : <span>{label} 暂不可用</span>}
          </li>
        ))}
      </ul>
    </main>
  );
}
