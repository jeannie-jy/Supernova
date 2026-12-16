import { z } from "zod";
import { currentUser } from "../../../../../../../src/auth/session";
import { artifactHeaders, gameCoverResponse } from "../../../../../../../src/games/artifact-access";

const ids = z.object({ gameId: z.uuid(), versionId: z.uuid() });

export async function GET(_: Request, { params }: { params: Promise<{ gameId: string; versionId: string }> }) {
  const parsed = ids.safeParse(await params);
  const user = parsed.success ? await currentUser() : undefined;
  return user && parsed.success
    ? gameCoverResponse(parsed.data.gameId, parsed.data.versionId, user.id)
    : new Response(null, { status: 404, headers: artifactHeaders });
}
