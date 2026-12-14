import type { ReactNode } from "react";
import { SiteHeader } from "./site-header";

export function AuthLayout({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <>
      <SiteHeader mode="auth" />
      <main className="shell auth-layout">
        <div aria-hidden="true" className="auth-art" />
        <section className="panel auth-panel stack">
          <div className="page-heading">
            <h1>{title}</h1>
            <p>{description}</p>
          </div>
          {children}
        </section>
      </main>
    </>
  );
}
