import Link from "next/link";

export default function GameNotFound() {
  return (
    <main>
      <h1>游戏暂不可用</h1>
      <Link href="/">返回首页</Link>
    </main>
  );
}
