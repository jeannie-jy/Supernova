import { artifactHeaders, startArtifactAccess } from "../../../../../../../src/games/artifact-access";

export async function GET(_: Request, context: { params: Promise<{ gameId: string; versionId: string }> }) {
  const { gameId, versionId } = await context.params;
  const access = await startArtifactAccess(gameId, versionId);
  return Response.json(access ?? { error: "Game unavailable." }, {
    status: access ? 200 : 404,
    headers: artifactHeaders,
  });
}
