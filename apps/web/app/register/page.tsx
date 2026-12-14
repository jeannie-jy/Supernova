"use client";

import { useActionState } from "react";
import Link from "next/link";
import { register, type RegistrationState } from "./actions";

export default function RegisterPage() {
  const [state, action, pending] = useActionState<RegistrationState, FormData>(
    register,
    { status: "idle", message: "" },
  );

  return (
    <main>
      <h1>注册 Supernova</h1>
      {state.status === "success" ? (
        <>
          <p role="status">{state.message}</p>
          <Link href="/login">登录</Link>
        </>
      ) : (
        <form action={action}>
          <p>
            <label htmlFor="email">邮箱</label>{" "}
            <input id="email" name="email" type="email" autoComplete="email" required />
          </p>
          <p>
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
          <button type="submit" disabled={pending}>注册</button>
          {state.status === "error" && <p role="alert">{state.message}</p>}
        </form>
      )}
    </main>
  );
}
