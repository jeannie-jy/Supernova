import { GamePlayer } from "../../../src/games/player";

export default async function PlayPage({ params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  return <main><h1>Play</h1><GamePlayer gameId={gameId} runtimeOrigin={process.env.RUNTIME_ORIGIN ?? "http://127.0.0.1:8080"} /></main>;
}
