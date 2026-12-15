import Link from "next/link";
import type { ReactNode } from "react";
import { logout } from "../../app/login/actions";

type Section = "discover" | "create" | "library";
const links = [
  { id: "discover", href: "/", title: "发现" },
  { id: "create", href: "/create", title: "创作" },
  { id: "library", href: "/my-games", title: "我的作品" },
] as const;

function MainLinks({ active }: { active?: Section }) {
  return links.map(({ id, href, title }) => (
    <Link key={id} href={href} aria-current={active === id ? "page" : undefined}>{title}</Link>
  ));
}

function AccountLinks() {
  return (
    <>
      <Link href="/favorites">我的收藏</Link>
      <Link href="/settings/account">账号设置</Link>
      <form action={logout}><button type="submit">退出登录</button></form>
    </>
  );
}

export function SiteHeader({ active, signedIn = false, mode = "site", actions }: {
  active?: Section;
  signedIn?: boolean;
  mode?: "site" | "auth" | "admin";
  actions?: ReactNode;
}) {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="wordmark">
          <img className="brand-mark" src="/icon.png" width={36} height={36} alt="" />
          Supernova
        </Link>
        {mode === "site" ? (
          <>
            <nav aria-label="主导航" className="site-nav"><MainLinks active={active} /></nav>
            <div className="site-actions">
              {signedIn ? (
                <>
                  <Link href="/create" className="btn btn-primary">＋ 新建游戏</Link>
                  <details className="menu">
                    <summary className="btn">账号</summary>
                    <div className="menu-panel"><AccountLinks /></div>
                  </details>
                </>
              ) : (
                <>
                  <Link href="/login" className="btn">登录</Link>
                  <Link href="/register" className="btn btn-primary">注册</Link>
                </>
              )}
            </div>
            <details className="menu mobile-menu">
              <summary className="btn">菜单</summary>
              <nav aria-label="移动导航" className="menu-panel">
                <MainLinks active={active} />
                {signedIn ? <AccountLinks /> : <><Link href="/login">登录</Link><Link href="/register">注册</Link></>}
              </nav>
            </details>
          </>
        ) : mode === "admin" ? (
          <><span className="badge">治理后台</span><div className="header-tail">{actions}</div></>
        ) : <Link href="/" className="header-tail">← 返回游戏发现</Link>}
      </div>
    </header>
  );
}
