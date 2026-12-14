import { eq } from "drizzle-orm";
import Link from "next/link";
import { SiteHeader } from "../../../src/ui/site-header";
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
    <>
      <SiteHeader signedIn />
      <main className="shell">
        <div className="page-heading"><h1>账号设置</h1><p>查看邮箱验证状态和第三方账号绑定。</p></div>
        <div className="split account-layout">
          <section className="panel panel-soft stack">
            <h2>{user.displayName ?? "个人资料"}</h2>
            <p className="meta">{user.email ?? "未关联邮箱"}</p>
            {user.email && <div><span className={`badge ${user.emailVerifiedAt ? "badge-success" : "badge-warning"}`}>
              {user.emailVerifiedAt ? "邮箱已验证" : "邮箱待验证"}
            </span></div>}
            <Link className="btn" href="/favorites">我的收藏</Link>
          </section>
          <section className="panel stack">
            <h2>第三方账号</h2>
            <p className="meta">绑定后可用对应的第三方账号登录。</p>
            {oauth && Object.hasOwn(results, oauth) && <p className="notice" role="status">{results[oauth]}</p>}
            <ul className="account-providers">
        {providers.map(({ id, label, enabled }) => (
          <li key={id}><strong>{label}</strong>
            {identities.some((identity) => identity.provider === id) ? (
              <span className="badge badge-success">{label} 已绑定</span>
            ) : enabled ? (
              <form action={`/auth/oauth/${id}/start`} method="post">
                <button className="btn-primary" type="submit">绑定 {label}</button>
              </form>
            ) : <span>{label} 暂不可用</span>}
          </li>
        ))}
            </ul>
          </section>
        </div>
      </main>
    </>
  );
}
