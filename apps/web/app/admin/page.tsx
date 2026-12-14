import { redirect } from "next/navigation";
import { currentAdmin, endAdminSession, requireAdmin, startAdminSession } from "../../src/auth/admin-session";
import { governanceInput, governanceQueues, moderate } from "../../src/games/governance";
import { reportReasons } from "../../src/games/reports";
import Link from "next/link";
import { z } from "zod";
import { generationCostTotals } from "../../src/generation/cost";
import { governanceMetrics, traceBusinessEvents } from "../../src/games/metrics";

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ error?: string; reports?: string; trace?: string }> }) {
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
  const { reports: mode, trace } = await searchParams;
  const [reports, inputs, publications, failures, restricted, audit] = await governanceQueues(mode === "closed");
  const traceId = z.uuid().safeParse(trace).data;
  const now = new Date();
  const [metrics, events, cost] = await Promise.all([
    governanceMetrics(), traceId ? traceBusinessEvents(traceId) : [],
    generationCostTotals(new Date(now.getTime() - 30 * 86400_000), now),
  ]);
  const percentage = (part: number, total: number) => total ? (100 * part / total).toFixed(1) + "%" : "暂无数据";
  const seconds = (ms: number | null) => ms === null ? "暂无数据" : (ms / 1000).toFixed(1) + " 秒";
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
      <h2>最近 30 天指标</h2>
      <dl>
        <dt>生成成功率</dt><dd>{percentage(metrics.succeeded, metrics.generations)}</dd>
        <dt>平均生成耗时</dt><dd>{seconds(metrics.generation_ms)}</dd>
        <dt>生成修复比例</dt><dd>{percentage(metrics.repaired, metrics.generations)}</dd>
        <dt>发布审核</dt><dd>通过 {metrics.approved} · 拒绝 {metrics.rejected}</dd>
        <dt>Play 启动</dt><dd>成功 {metrics.play_ready} · 失败 {metrics.play_failed}</dd>
        <dt>举报平均处理时长</dt><dd>{seconds(metrics.report_ms)}</dd>
      </dl>
      <h3>模型成本</h3>
      <ul>{cost.map((item) => <li key={[item.taskId, item.model, item.category, item.currency].join("/")}>
        {item.taskId} · {item.model} · {item.category} · {item.calls} 次调用
        {item.estimatedNanodollars !== null && <> · {item.currency} {(Number(item.estimatedNanodollars) / 1e9).toFixed(6)}</>}
        {item.unknownCalls > 0 && <> · {item.unknownCalls} 次待核对</>}
      </li>)}</ul>
      <form action="/admin" method="get">
        <label>关联标识 <input name="trace" defaultValue={traceId ?? ""} required /></label>
        <button type="submit">追踪事件</button>
      </form>
      {traceId && <ol aria-label="关联事件">{events.map((item, index) => (
        <li key={index}>{new Date(item.at).toISOString()} · {item.event} · {item.source_id}{item.detail && <> · {item.detail}</>}</li>
      ))}</ol>}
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
