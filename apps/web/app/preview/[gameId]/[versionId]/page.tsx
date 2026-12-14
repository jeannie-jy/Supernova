import { GamePlayer } from "../../../../src/games/player";
import { currentUser } from "../../../../src/auth/session";
import { ownedVersion } from "../../../../src/games/owned-games";
import Link from "next/link";

export default async function PreviewPage({
  params,
}: {
  params: Promise<{ gameId: string; versionId: string }>;
}) {
  const { gameId, versionId } = await params;
  const user = await currentUser();
  const version = user ? await ownedVersion(user.id, gameId, versionId) : undefined;
  return (
    <main>
      <h1>游戏预览</h1>
      {version ? (
        <>
          <p>{version.title} · 版本 {version.number}</p>
          <Link href={`/my-games?game=${gameId}#version-history`}>返回版本历史</Link>
          {" · "}<Link href={`/create?game=${gameId}&version=${versionId}`}>再次编辑或重新生成</Link>
          <GamePlayer gameId={gameId} versionId={versionId} runtimeOrigin={process.env.RUNTIME_ORIGIN ?? "http://127.0.0.1:8080"} />
        </>
      ) : <p>游戏暂不可用。</p>}
    </main>
  );
}
