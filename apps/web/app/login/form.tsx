"use client";

import { useActionState } from "react";
import { login } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [message, action, pending] = useActionState(login, "");

  return (
    <form action={action}>
      <input type="hidden" name="next" value={next} />
      <p>
        <label htmlFor="email">邮箱</label>{" "}
        <input id="email" name="email" type="email" autoComplete="email" required />
      </p>
      <p>
        <label htmlFor="password">密码</label>{" "}
        <input id="password" name="password" type="password" autoComplete="current-password" required />
      </p>
      <button type="submit" disabled={pending}>登录</button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}
