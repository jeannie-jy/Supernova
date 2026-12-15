import { z } from "zod";
import { currentUser } from "../auth/session";
import { generationInputSchema, submitGeneration } from "./submit";

const headers = { "Cache-Control": "private, no-store" };
const statusByError = {
  idempotency_conflict: 409, daily_limit: 429, concurrent_limit: 429,
  invalid_attachments: 422, game_unavailable: 404,
  custom_generation_unavailable: 403,
  analysis_required: 409,
};

export async function generationRequest(request: Request, gameId?: string) {
  const origin = process.env.APP_ORIGIN ?? new URL(request.url).origin;
  if (origin !== request.headers.get("origin") || !request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "invalid_request" }, { status: 403, headers });
  }
  const user = await currentUser();
  if (!user) return Response.json({ error: "login_required" }, { status: 401, headers });
  if (!user.emailVerifiedAt && !user.hasOAuthIdentity) {
    return Response.json({ error: "verification_required" }, { status: 403, headers });
  }
  if (gameId !== undefined && !z.uuid().safeParse(gameId).success) {
    return Response.json({ error: "game_unavailable" }, { status: 404, headers });
  }
  const payload = generationInputSchema.safeParse(await request.json().catch(() => undefined));
  if (!payload.success) return Response.json({ error: "invalid_input" }, { status: 422, headers });

  try {
    const result = await submitGeneration(user.id, payload.data, gameId);
    return Response.json(result, { status: result.error ? statusByError[result.error] : 202, headers });
  } catch {
    console.error("Generation submission transaction failed.");
    return Response.json({ error: "queue_unavailable" }, { status: 503, headers });
  }
}
