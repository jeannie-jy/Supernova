"use client";

import { useRef, type ReactNode } from "react";
import styles from "./player.module.css";

export function ReportDialog({ title, children }: { title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()}>举报游戏</button>
      <dialog className={`panel ${styles.dialog}`} ref={dialog} aria-labelledby="report-title">
        <h2 id="report-title">举报《{title}》</h2>
        <p className={`meta ${styles.reportDescription}`}>举报将关联当前游玩的公开版本。</p>
        {children}
        <div className={`actions ${styles.reportActions}`}>
          <button type="button" onClick={() => dialog.current?.close()}>取消</button>
          <button type="submit" className="btn-primary" form="report-form">提交举报</button>
        </div>
      </dialog>
    </>
  );
}
