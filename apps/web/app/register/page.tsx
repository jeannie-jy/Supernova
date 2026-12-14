"use client";

import { useActionState } from "react";
import Link from "next/link";
import { AuthLayout } from "../../src/ui/auth-layout";
import { register, type RegistrationState } from "./actions";

export default function RegisterPage() {
  const [state, action, pending] = useActionState<RegistrationState, FormData>(
    register,
    { status: "idle", message: "" },
  );

  return (
    <AuthLayout title="注册 Supernova" description="用邮箱创建账号，验证后即可生成游戏。">
      {state.status === "success" ? (
        <>
          <p className="notice" role="status">{state.message}</p>
          <Link href="/login">登录</Link>
        </>
      ) : (
        <form className="stack" action={action}>
          <p className="field">
            <label htmlFor="email">邮箱</label>{" "}
            <input id="email" name="email" type="email" autoComplete="email" required />
          </p>
          <p className="field">
            <label htmlFor="password">密码</label>{" "}
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
            />
          </p>
          <button className="btn-primary" type="submit" disabled={pending}>{pending ? "注册中…" : "注册"}</button>
          <p className="meta">已有账号？ <Link href="/login">登录</Link></p>
          {state.status === "error" && <p className="notice notice-error" role="alert">{state.message}</p>}
        </form>
      )}
    </AuthLayout>
  );
}
