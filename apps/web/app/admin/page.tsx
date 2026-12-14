import { redirect } from "next/navigation";
import { currentAdmin, endAdminSession, requireAdmin, startAdminSession } from "../../src/auth/admin-session";
import { governanceInput, governanceQueues, moderate } from "../../src/games/governance";
import { reportReasons } from "../../src/games/reports";
import Link from "next/link";

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ error?: string; reports?: string }> }) {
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
  async function decide(form: FormData) {
    "use server";
    const session = await requireAdmin();
    const parsed = governanceInput.safeParse(Object.fromEntries(form));
    if (parsed.success) await moderate(session.id, parsed.data);
    redirect("/admin");
  }
  const { reports: mode } = await searchParams;
  const [reports, inputs, publications, failures, restricted, audit] = await governanceQueues(mode === "closed");
  function controls(id: string, options: [string, string][]) {
    return (
      <form action={decide}>
        <input type="hidden" name="id" value={id} />
        <label>处置原因 <input name="reason" required maxLength={500} /></label>{" "}
        {options.map(([value, label]) => <button key={value} name="action" value={value}>{label}</button>)}
      </form>
    );
  }
  return (
    <main>
      <h1>治理后台</h1>
      <form action={logout}><button type="submit">退出后台</button></form>
      <h2>举报</h2>
      <p><Link href="/admin">待处理</Link>{" · "}<Link href="/admin?reports=closed">已结案</Link></p>
      <ul>{reports.map((report) => <li key={report.id}>
        <p>{reportReasons[report.reason as keyof typeof reportReasons]} · 作品 {report.gameId} · 版本 {report.versionId}</p>
        <p>{report.description}</p>
        {!report.closedAt && controls(report.id, [["close_report", "关闭举报"]])}
        {controls(report.gameId, [["restrict", "限制公开"]])}
      </li>)}</ul>
      <h2>输入人工审核</h2>
      <ul>{inputs.map((item) => <li key={item.attemptId}>
        <p>尝试 {item.attemptId}</p>
        {controls(item.attemptId, [["approve_input", "批准生成输入"], ["reject_input", "拒绝生成输入"]])}
      </li>)}</ul>
      <h2>发布审核与异常包</h2>
      <ul>{publications.map((item) => <li key={item.id}>
        <p>版本 {item.versionId} · {item.reviewReason}</p>
        {item.status === "needs_review" && controls(item.id, [["approve_publication", "批准发布"], ["reject_publication", "拒绝发布"]])}
        {controls(item.gameId, [["restrict", "限制公开"]])}
      </li>)}</ul>
      <h2>失败任务</h2>
      <ul>{failures.map((item) => <li key={item.taskId}>
        <p>任务 {item.taskId} · {item.failure}</p>
        {["temporarily_unavailable", "internal_error"].includes(item.failure ?? "") &&
          controls(item.taskId, [["retry_task", "重试任务"]])}
      </li>)}</ul>
      <h2>受限作品</h2>
      <ul>{restricted.map((item) => <li key={item.id}>
        <p>作品 {item.id}</p>{controls(item.id, [["restore", "解除限制"]])}
      </li>)}</ul>
      <h2>处置记录</h2>
      <ul>{audit.map((item, index) => <li key={index}>{item.action} · {item.targetId} · {item.reason}</li>)}</ul>
    </main>
  );
}
