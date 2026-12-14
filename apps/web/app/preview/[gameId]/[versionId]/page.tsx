import Link from "next/link";
import { GamePlayer } from "../../../../src/games/player";
import { currentUser } from "../../../../src/auth/session";
import { ownedVersion } from "../../../../src/games/owned-games";
import { SiteHeader } from "../../../../src/ui/site-header";

export default async function PreviewPage({ params }: { params: Promise<{ gameId: string; versionId: string }> }) {
  const { gameId, versionId } = await params;
  const user = await currentUser();
  const version = user ? await ownedVersion(user.id, gameId, versionId) : undefined;

  return (
    <>
      <SiteHeader active={user ? "library" : undefined} signedIn={Boolean(user)} />
      <main className="shell">
        {version && <Link className="back-link" href={`/my-games?game=${gameId}#version-history`}>← 返回版本历史</Link>}
        <div className="page-heading">
          <h1>{version?.title ?? "游戏预览"}</h1>
          {version && <div className="badges"><span className="badge badge-peach">私有预览</span><span className="meta">版本 {version.number} · 仅作品所有者可访问</span></div>}
        </div>
        {version ? (
          <GamePlayer gameId={gameId} versionId={versionId} runtimeOrigin={process.env.RUNTIME_ORIGIN ?? "http://127.0.0.1:8080"}
            options={<>
              <Link className="btn btn-primary" href={`/my-games/${gameId}/publish/${versionId}`}>填写发布资料</Link>
              <Link className="btn" href={`/create?game=${gameId}&version=${versionId}`}>再次编辑或重新生成</Link>
            </>} />
        ) : <p className="panel">游戏暂不可用。</p>}
      </main>
    </>
  );
}
