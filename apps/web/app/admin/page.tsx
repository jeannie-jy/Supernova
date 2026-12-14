import { count } from "drizzle-orm";
import { redirect } from "next/navigation";
import { currentAdmin, endAdminSession, startAdminSession } from "../../src/auth/admin-session";
import { db } from "../../src/db";
import { inputReviews, publicationRequests } from "../../src/db/schema";

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const admin = await currentAdmin();
  if (!admin) {
    const { error } = await searchParams;
    async function login(form: FormData) {
      "use server";
      const result = await startAdminSession(form.get("password"));
      redirect(result === "ok" ? "/admin" : "/admin?error=" + result);
    }
    return (
      <main>
        <h1>管理员登录</h1>
        {error && <p role="alert">{error === "limited" ? "尝试次数过多，请稍后再试。" : "管理员密码无效。"}</p>}
        <form action={login}>
          <label>管理员密码 <input type="password" name="password" required maxLength={512} autoComplete="current-password" /></label>
          <button type="submit">进入后台</button>
        </form>
      </main>
    );
  }
  async function logout() {
    "use server";
    await endAdminSession();
    redirect("/admin");
  }
  const [[inputs], [publications]] = await Promise.all([
    db.select({ total: count() }).from(inputReviews),
    db.select({ total: count() }).from(publicationRequests),
  ]);
  return (
    <main>
      <h1>治理后台</h1>
      <p>输入审核记录 {inputs.total}</p>
      <p>发布审核记录 {publications.total}</p>
      <form action={logout}><button type="submit">退出后台</button></form>
    </main>
  );
}
