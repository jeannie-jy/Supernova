"use client";

import Link from "next/link";
import { useActionState } from "react";
import { login } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [message, action, pending] = useActionState(login, "");

  return (
    <form className="stack" action={action}>
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="email">邮箱</label>
        <input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="field">
        <div className="auth-field-label"><label htmlFor="password">密码</label><Link href="/forgot-password">忘记密码</Link></div>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      <button className="btn-primary" type="submit" disabled={pending}>{pending ? "登录中…" : "登录"}</button>
      {message && <p className="notice notice-error" role="alert">{message}</p>}
    </form>
  );
}
