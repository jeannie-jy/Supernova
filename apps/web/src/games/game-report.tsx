import { redirect } from "next/navigation";
import { ReportDialog } from "./report-dialog";
import { reportGame, reportReasons } from "./reports";
import styles from "./player.module.css";

const messages: Record<string, string> = {
  sent: "举报已受理。", duplicate: "你已经就此原因举报过该版本。",
  limited: "举报过于频繁，请稍后再试。", unavailable: "当前版本已变更，请刷新后重试。",
  invalid: "请检查举报原因和补充说明。",
};

export function GameReport({ gameId, versionId, title, returnTo, status }: {
  gameId: string; versionId: string; title: string; returnTo: string; status?: string;
}) {
  async function send(form: FormData) {
    "use server";
    const result = await reportGame(gameId, versionId, { reason: form.get("reason"), description: form.get("description") });
    redirect(`${returnTo}${returnTo.includes("?") ? "&" : "?"}report=${result}#report`);
  }

  return (
    <div id="report" className="stack">
      <ReportDialog title={title}>
        <form className="stack report-form" action={send} id="report-form">
          <fieldset className={styles.reasons}>
            <legend>举报原因</legend>
            {Object.entries(reportReasons).map(([value, label]) => (
              <label key={value}><input type="radio" name="reason" value={value} required />{label}</label>
            ))}
          </fieldset>
          <label className="field">补充说明（选填）<textarea name="description" maxLength={500} rows={3} /></label>
        </form>
      </ReportDialog>
      {status && Object.hasOwn(messages, status) && (
        <p className={`notice ${status === "sent" ? "" : "notice-error"}`} role="status">{messages[status]}</p>
      )}
    </div>
  );
}
