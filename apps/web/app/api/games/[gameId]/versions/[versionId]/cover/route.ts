import { z } from "zod";
import { currentUser } from "../../../../../../../src/auth/session";
import { artifactHeaders, privateCoverPreviews } from "../../../../../../../src/games/artifact-access";

const ids = z.object({ gameId: z.uuid(), versionId: z.uuid() });

export async function GET(_: Request, { params }: { params: Promise<{ gameId: string; versionId: string }> }) {
  const parsed = ids.safeParse(await params);
  const user = parsed.success ? await currentUser() : undefined;
  const [cover] = user && parsed.success
    ? await privateCoverPreviews(user.id, parsed.data.gameId, parsed.data.versionId, true).catch(() => [])
    : [];
  return cover
    ? new Response(null, { status: 302, headers: { ...artifactHeaders, Location: cover.url } })
    : new Response(null, { status: 404, headers: artifactHeaders });
}
