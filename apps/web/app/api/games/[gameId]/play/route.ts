import { artifactHeaders, recordPublicPlay, startArtifactAccess } from "../../../../../src/games/artifact-access";

type Context = { params: Promise<{ gameId: string }> };

export async function GET(request: Request, context: Context) {
  const session = new URL(request.url).searchParams.get("session");
  const access = await startArtifactAccess((await context.params).gameId, undefined, session);
  return Response.json(access ?? { error: "Game unavailable." }, {
    status: access ? 200 : 404,
    headers: artifactHeaders,
  });
}

export async function POST(request: Request, context: Context) {
  const origin = request.headers.get("origin");
  const appOrigin = process.env.APP_ORIGIN ?? new URL(request.url).origin;
  if (origin !== appOrigin || !request.headers.get("content-type")?.startsWith("application/json")) {
    return new Response(null, { status: 403, headers: artifactHeaders });
  }

  const input: unknown = await request.json().catch(() => undefined);
  const accepted = await recordPublicPlay((await context.params).gameId, input);
  return new Response(null, { status: accepted ? 204 : 403, headers: artifactHeaders });
}
