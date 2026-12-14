import { artifactHeaders, exchangeArtifactAccess } from "../../../../src/games/artifact-access";

export async function POST(request: Request) {
  const input: unknown = await request.json().catch(() => undefined);
  const access = await exchangeArtifactAccess(input);
  return Response.json(access ?? { error: "Resource access denied." }, {
    status: access ? 200 : 403,
    headers: artifactHeaders,
  });
}
