import { GamePlayer } from "../../../../src/games/player";

export default async function PreviewPage({
  params,
}: {
  params: Promise<{ gameId: string; versionId: string }>;
}) {
  const { gameId, versionId } = await params;
  return (
    <main>
      <h1>游戏预览</h1>
      <GamePlayer gameId={gameId} versionId={versionId} runtimeOrigin={process.env.RUNTIME_ORIGIN ?? "http://127.0.0.1:8080"} />
    </main>
  );
}
