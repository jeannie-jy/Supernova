import { gameplayInputSchema } from "@supernova/shared";
import { z } from "zod";
import { currentUser } from "../../../src/auth/session";
import { getGameplayAnalysis, startGameplayAnalysis } from "../../../src/generation/gameplay-analysis";
import { getBoss } from "../../../src/generation/submit";

const headers = { "Cache-Control": "private, no-store" };
const requestSchema = gameplayInputSchema.strict().extend({ targetGameId: z.uuid().nullable() });

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "login_required" }, { status: 401, headers });
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get("id"));
  const result = id.success && await getGameplayAnalysis(user.id, id.data);
  return result ? Response.json(result, { headers }) :
    Response.json({ error: "analysis_required" }, { status: 404, headers });
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== (process.env.APP_ORIGIN ?? new URL(request.url).origin) ||
      !request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "invalid_request" }, { status: 403, headers });
  }
  const user = await currentUser();
  if (!user) return Response.json({ error: "login_required" }, { status: 401, headers });
  if (!user.emailVerifiedAt && !user.hasOAuthIdentity) {
    return Response.json({ error: "verification_required" }, { status: 403, headers });
  }
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 422, headers });
  const { targetGameId, ...input } = parsed.data;
  try {
    const result = await startGameplayAnalysis(await getBoss(), user.id, targetGameId, input);
    const status = "id" in result ? 202 : result.error === "game_unavailable" ? 404 : result.error === "analysis_limit" ? 429 : 422;
    return Response.json(result, { status, headers });
  } catch {
    return Response.json({ error: "queue_unavailable" }, { status: 503, headers });
  }
}
