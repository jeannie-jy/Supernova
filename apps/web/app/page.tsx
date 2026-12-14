import { serviceIdentitySchema } from "@supernova/shared";
import Link from "next/link";

const identity = serviceIdentitySchema.parse({
  platform: "Supernova",
  service: "web",
});

export default function Home() {
  return (
    <main>
      <h1>{identity.platform}</h1>
      <nav aria-label="账号">
        <Link href="/create">Create</Link>{" "}
        <Link href="/my-games">我的作品</Link>{" "}
        <Link href="/settings/account">账号设置</Link>{" "}
        <Link href="/login">登录</Link>{" "}
        <Link href="/register">注册</Link>
      </nav>
    </main>
  );
}
