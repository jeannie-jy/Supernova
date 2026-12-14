import { artifactHeaders, startArtifactAccess } from "../../../../../src/games/artifact-access";

export async function GET(_: Request, context: { params: Promise<{ gameId: string }> }) {
  const access = await startArtifactAccess((await context.params).gameId);
  return Response.json(access ?? { error: "Game unavailable." }, {
    status: access ? 200 : 404,
    headers: artifactHeaders,
  });
}
