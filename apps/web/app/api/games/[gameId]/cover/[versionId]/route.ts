import { gameCoverResponse } from "../../../../../../src/games/artifact-access";

export async function GET(_: Request, { params }: { params: Promise<{ gameId: string; versionId: string }> }) {
  const { gameId, versionId } = await params;
  return gameCoverResponse(gameId, versionId);
}
