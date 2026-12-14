import { artifactHeaders, publishedCover } from "../../../../../../src/games/artifact-access";

export async function GET(_: Request, { params }: { params: Promise<{ gameId: string; versionId: string }> }) {
  const { gameId, versionId } = await params;
  const cover = await publishedCover(gameId, versionId);
  return cover ? new Response(null, { status: 302, headers: { ...artifactHeaders, Location: cover } }) :
    new Response(null, { status: 404, headers: artifactHeaders });
}
