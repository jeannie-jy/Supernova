import { redirect } from "next/navigation";
import Link from "next/link";
import { z } from "zod";
import { draftReviewEvidence } from "@supernova/shared";
import { currentAdmin, endAdminSession, requireAdmin, startAdminSession } from "../../src/auth/admin-session";
import { generationCostTotals } from "../../src/generation/cost";
import { draftReviewDetails, governanceInput, governanceQueues, moderate } from "../../src/games/governance";
import { governanceMetrics, traceBusinessEvents } from "../../src/games/metrics";
import { reportReasons } from "../../src/games/reports";
import { SiteHeader } from "../../src/ui/site-header";
import styles from "./admin.module.css";

const sections = {
  reports: "举报", inputs: "草稿内容审核", packages: "发布审核与异常包", failures: "失败任务",
  restricted: "受限作品", audit: "处置记录", cost: "生成成本",
};
const dateTime = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });
const percentage = (part: number, total: number) => total ? (100 * part / total).toFixed(1) + "%" : "暂无数据";
const seconds = (ms: number | null) => ms === null ? "暂无数据" : (ms / 1000).toFixed(1) + " 秒";
const evidenceSource = {
  idea: "创意原文", purpose: "附件用途", document: "文档文字", transcript: "视频转写", image: "图片或视频画面",
};

function reviewSources(evidence: unknown) {
  const sources = draftReviewEvidence.safeParse(evidence).data?.map(({ source }) => evidenceSource[source]) ?? [];
  return sources.length ? `自动审核建议人工核查 · ${[...new Set(sources)].join("、")}` : "未记录触发原因";
}

export default async function AdminPage({ searchParams }: {
  searchParams: Promise<{ error?: string; reports?: string; report?: string; trace?: string; section?: string; analysis?: string }>;
}) {
  const [admin, params] = await Promise.all([currentAdmin(), searchParams]);
  if (!admin) {
    async function login(form: FormData) {
      "use server";
      const result = await startAdminSession(form.get("password"));
      redirect(result === "ok" ? "/admin" : "/admin?error=" + result);
    }
    return (
      <>
        <SiteHeader mode="admin" actions="独立管理员入口" />
        <main className={`shell ${styles.login}`}>
          <section className="panel stack">
            <h1>管理员登录</h1>
            <p className="meta">请输入管理员密码，进入平台治理后台。</p>
            {params.error && <p className="notice notice-error" role="alert">{params.error === "limited" ? "尝试次数过多，请稍后再试。" : "管理员密码无效。"}</p>}
            <form className="stack" action={login}>
              <label className="field">管理员密码<input type="password" name="password" required maxLength={512} autoComplete="current-password" /></label>
              <button className="btn-dark" type="submit">进入治理后台</button>
            </form>
          </section>
        </main>
      </>
    );
  }

  const closed = params.reports === "closed";
  const traceId = z.uuid().safeParse(params.trace).data;
  const section = params.section && Object.hasOwn(sections, params.section)
    ? params.section as keyof typeof sections : traceId ? "cost" : "reports";
  const reportId = z.uuid().safeParse(params.report).data;
  const queueUrl = closed ? "/admin?reports=closed" : "/admin";
  const now = new Date();
  const [queues, metrics, events, cost] = await Promise.all([
    governanceQueues(closed), governanceMetrics(), traceId ? traceBusinessEvents(traceId) : [],
    section === "cost" ? generationCostTotals(new Date(now.getTime() - 30 * 86400_000), now) : [],
  ]);
  const [reports, inputs, publications, failures, restricted, audit, draftAnalyses] = queues;
  const report = reports.find(({ id }) => id === reportId) ?? reports[0];
  const selectedAnalysis = section === "inputs" ? z.uuid().safeParse(params.analysis).data : undefined;
  const draft = selectedAnalysis ? await draftReviewDetails(selectedAnalysis) : undefined;

  async function logout() {
    "use server";
    await endAdminSession();
    redirect("/admin");
  }

  async function decide(form: FormData) {
    "use server";
    const session = await requireAdmin();
    const button = String(form.get("decision")).split(":");
    const parsed = governanceInput.safeParse({ action: button[0], id: button[1], reason: form.get("reason") });
    if (parsed.success) await moderate(session.id, parsed.data);
    redirect(section === "reports" ? queueUrl : "/admin?section=" + section);
  }

  function controls(options: [string, string, string][]) {
    return (
      <form className="stack" action={decide}>
        <label className="field">处置原因<input name="reason" required maxLength={500} placeholder="填写核查结果及理由" /></label>
        <div className="actions">{options.map(([value, id, label]) => (
          <button key={value} className={["restrict", "reject_input", "reject_publication"].includes(value) ? "btn-danger" : undefined}
            name="decision" value={`${value}:${id}`}>{label}</button>
        ))}</div>
      </form>
    );
  }

  const cards = [
    ["生成成功率", percentage(metrics.succeeded, metrics.generations), `${metrics.succeeded} / ${metrics.generations} 次尝试`],
    ["平均生成耗时", seconds(metrics.generation_ms), "按完成的执行尝试统计"],
    ["发布成功率", percentage(metrics.approved, metrics.approved + metrics.rejected), `通过 ${metrics.approved} · 拒绝 ${metrics.rejected}`],
    ["Play 加载失败率", percentage(metrics.play_failed, metrics.play_ready + metrics.play_failed), "按公开启动结果统计"],
  ];
  const queuesBySection = {
    inputs: [...inputs.map((item) => ({
      id: item.attemptId, label: `尝试 ${item.attemptId}`,
      actions: controls([["approve_input", item.attemptId, "批准生成输入"], ["reject_input", item.attemptId, "拒绝生成输入"]]),
    }))],
    packages: publications.map((item) => ({
      id: item.id, label: `版本 ${item.versionId} · ${item.reviewReason ?? "等待审核"}`,
      actions: controls([
        ...(item.status === "needs_review" ? [
          ["approve_publication", item.id, "批准发布"], ["reject_publication", item.id, "拒绝发布"],
        ] satisfies [string, string, string][] : []),
        ["restrict", item.gameId, "限制公开"],
      ]),
    })),
    failures: failures.map((item) => ({
      id: item.taskId, label: `任务 ${item.taskId} · ${item.failure ?? "失败"}`,
      actions: ["temporarily_unavailable", "internal_error", "invalid_test_cases"].includes(item.failure ?? "") ? controls([["retry_task", item.taskId, "重试任务"]]) : null,
    })),
    restricted: restricted.map((item) => ({
      id: item.id, label: `作品 ${item.id}`, actions: controls([["restore", item.id, "解除限制"]]),
    })),
  };

  return (
    <>
      <SiteHeader mode="admin" actions={<form action={logout}><button type="submit">退出后台</button></form>} />
      <main className="shell stack">
        <div className={styles.heading}>
          <div className="page-heading"><h1>治理后台</h1><p>跟踪举报、审核异常、失败任务和生成成本。</p></div>
          <span className="meta">最近 30 天</span>
        </div>
        <dl className={styles.metrics}>
          {cards.map(([label, value, description]) => (
            <div className="panel" key={label}><dt className="meta">{label}</dt><dd>{value}</dd><dd className="meta">{description}</dd></div>
          ))}
        </dl>
        <p className="meta">生成修复比例 {percentage(metrics.repaired, metrics.generations)} · 举报平均处理时长 {seconds(metrics.report_ms)}</p>
        <nav className="actions" aria-label="治理队列">
          {Object.entries(sections).map(([key, label]) => (
            <Link key={key} className={`btn ${section === key ? "btn-dark" : ""}`} aria-current={section === key ? "page" : undefined}
              href={key === "reports" ? queueUrl : "/admin?section=" + key}>{label}</Link>
          ))}
        </nav>
        {section === "reports" ? (
          <div className={`split ${styles.reports}`}>
            <section className="panel stack">
              <div className={styles.heading}>
                <h2>举报队列</h2>
                <nav className="actions" aria-label="举报状态">
                  <Link className={`btn ${closed ? "" : "btn-soft"}`} href="/admin">待处理</Link>
                  <Link className={`btn ${closed ? "btn-soft" : ""}`} href="/admin?reports=closed">已结案</Link>
                </nav>
              </div>
              {reports.length ? <ul className={styles.list}>{reports.map((item) => (
                <li key={item.id}>
                  <Link className={styles.report} href={queueUrl + (closed ? "&" : "?") + "report=" + item.id}
                    aria-current={item.id === report?.id ? "true" : undefined}>
                    <span><strong>{item.title || `作品 ${item.gameId.slice(0, 8)}`}</strong><br /><time className="meta" dateTime={item.createdAt.toISOString()}>{dateTime.format(item.createdAt)}</time></span>
                    <span className="badge badge-warning">{reportReasons[item.reason as keyof typeof reportReasons] ?? item.reason}</span>
                  </Link>
                </li>
              ))}</ul> : <p className="meta">暂无{closed ? "已结案" : "待处理"}举报。</p>}
            </section>
            <section className="panel stack">
              <h2>举报详情</h2>
              {report ? <>
                <div><span className={`badge ${report.closedAt ? "badge-success" : "badge-warning"}`}>{report.closedAt ? "已结案" : "待处理"}</span></div>
                <h3>{report.title || report.gameId}</h3>
                <p className="meta">公开版本 {report.versionId}</p>
                <div className="notice"><strong>玩家补充说明</strong><p>{report.description || "未填写补充说明。"}</p></div>
                {controls([
                  ...(!report.closedAt ? [["close_report", report.id, "关闭举报"]] satisfies [string, string, string][] : []),
                  ["restrict", report.gameId, "限制公开访问"],
                ])}
              </> : <p className="meta">选择一条举报查看详情。</p>}
            </section>
          </div>
        ) : section === "cost" ? (
          <section className="panel stack">
            <h2>生成成本</h2>
            {cost.length ? <ul className={styles.data}>{cost.map((item) => (
              <li key={[item.taskId, item.analysisId, item.attempt, item.stage, item.model, item.category, item.currency, item.pricingVersion].join("/")}>
                {item.mode === "custom" ? "自定义" : item.mode === "preset" ? "预设" : "待分流"} · {item.taskId ?? item.analysisId} ·
                {item.attempt ? ` 尝试 ${item.attempt}` : " 玩法分析"} · {item.stage} · {item.model} · {item.category} · {item.calls} 次调用
                {item.pricingVersion && <> · {item.pricingVersion}</>}
                {item.estimatedNanodollars !== null && <> · {item.currency} {(Number(item.estimatedNanodollars) / 1e9).toFixed(6)}</>}
                {item.unknownCalls > 0 && <> · {item.unknownCalls} 次待核对</>}
              </li>
            ))}</ul> : <p className="meta">暂无成本记录。</p>}
            <form className="actions" action="/admin" method="get">
              <input type="hidden" name="section" value="cost" />
              <label className="field">关联标识<input name="trace" defaultValue={traceId ?? ""} required /></label>
              <button type="submit">追踪事件</button>
            </form>
            {traceId && (events.length ? <ol className={styles.data} aria-label="关联事件">{events.map((item, index) => (
              <li key={index}>{new Date(item.at).toISOString()} · {item.event} · {item.source_id}{item.detail && <> · {item.detail}</>}</li>
            ))}</ol> : <p className="meta">没有找到关联事件。</p>)}
          </section>
        ) : section === "audit" ? (
          <section className="panel stack">
            <h2>处置记录</h2>
            {audit.length ? <ul className={styles.data}>{audit.map((item, index) => (
              <li key={index}>{dateTime.format(item.createdAt)} · {item.action} · {item.targetId} · {item.reason}</li>
            ))}</ul> : <p className="meta">暂无处置记录。</p>}
          </section>
        ) : section === "inputs" ? (
          <section className="panel stack">
            <h2>草稿内容审核</h2>
            {draftAnalyses.length ? <ul className={styles.data}>{draftAnalyses.map((item) => (
              <li className="stack" key={item.id}>
                <Link href={`/admin?section=inputs&analysis=${item.id}#draft-review`} aria-current={item.id === selectedAnalysis ? "true" : undefined}>
                  {item.summary || "查看草稿"}
                </Link>
                <p className="meta">{dateTime.format(item.createdAt)} · {item.attachmentCount ?? 0} 个附件 · {reviewSources(item.evidence)}</p>
              </li>
            ))}</ul> : <p className="meta">暂无待审核草稿。</p>}
            {selectedAnalysis && (draft ? <div id="draft-review" className="stack">
              <h3>草稿审核详情</h3>
              <p className="meta">分析记录 · {selectedAnalysis}</p>
              <h4>创意原文</h4>
              <p className={styles.reviewText}>{draft.idea}</p>
              <h4>转人工原因</h4>
              <p>{reviewSources(draft.evidence)}</p>
              {draft.evidence.length > 0 && <ul className={styles.data}>{draft.evidence.map((item, index) => (
                <li key={index}>
                  {evidenceSource[item.source]}
                  {item.attachmentId && <> · {draft.attachments.find(({ id }) => id === item.attachmentId)?.file?.filename ?? "附件暂不可用"}</>}
                  {item.excerpt && <p className={styles.reviewText}>送审片段开头 · {item.excerpt}</p>}
                </li>
              ))}</ul>}
              <h4>附件</h4>
              {draft.attachments.length ? <ul className={styles.data}>{draft.attachments.map(({ id, purpose, file }) => {
                const url = `/admin/draft-attachment?analysis=${selectedAnalysis}&attachment=${id}`;
                return <li className="stack" key={id}>
                  <strong>{file?.filename ?? "附件暂不可用"}</strong>
                  {purpose && <p className={styles.reviewText}>{purpose}</p>}
                  {file?.mediaType.startsWith("image/") && <img className={styles.reviewMedia} src={url} loading="lazy" alt={file.filename} />}
                  {file?.mediaType.startsWith("video/") && <video className={styles.reviewMedia} src={url} controls preload="metadata" />}
                  {file && <div className="actions">
                    {file.mediaType.startsWith("text/") && <a href={url} target="_blank" rel="noopener noreferrer">查看文档原文</a>}
                    <a href={url + "&download=1"}>下载附件</a>
                  </div>}
                </li>;
              })}</ul> : <p className="meta">没有附件。</p>}
              <form className="stack" action={decide}>
                <label className="field">审核说明
                  <textarea name="reason" rows={3} required maxLength={500} placeholder="拒绝时，创作者会看到这段说明" />
                </label>
                <div className="actions">
                  <button className="btn-primary" name="decision" value={`approve_input:${selectedAnalysis}`}>通过审核</button>
                  <button className="btn-danger" name="decision" value={`reject_input:${selectedAnalysis}`}>拒绝草稿</button>
                </div>
              </form>
            </div> : <p className="notice">该草稿已处理或暂不可用。</p>)}
            {queuesBySection.inputs.length > 0 && <>
              <h3>生成任务输入审核</h3>
              <ul className={styles.data}>{queuesBySection.inputs.map((item) => (
                <li className="stack" key={item.id}><p>{item.label}</p>{item.actions}</li>
              ))}</ul>
            </>}
          </section>
        ) : (
          <section className="panel stack">
            <h2>{sections[section]}</h2>
            {queuesBySection[section].length ? <ul className={styles.data}>{queuesBySection[section].map((item) => (
              <li className="stack" key={item.id}><p>{item.label}</p>{item.actions}</li>
            ))}</ul> : <p className="meta">暂无待处理记录。</p>}
          </section>
        )}
      </main>
    </>
  );
}
