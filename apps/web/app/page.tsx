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
      <Link href="/register">注册</Link>
    </main>
  );
}
