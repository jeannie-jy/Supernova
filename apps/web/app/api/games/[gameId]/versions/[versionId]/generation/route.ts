import { z } from "zod";
import { currentUser } from "../../../../../../../src/auth/session";
import { submitGeneration } from "../../../../../../../src/generation/submit";
import { saveVersionDraft, versionInput, versionInputSchema } from "../../../../../../../src/generation/version-input";

const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), draft: versionInputSchema }),
  z.object({ action: z.literal("regenerate"), idempotencyKey: z.uuid(), analysisId: z.uuid() }),
]);

export async function POST(request: Request, context: { params: Promise<{ gameId: string; versionId: string }> }) {
  if (request.headers.get("origin") !== (process.env.APP_ORIGIN ?? new URL(request.url).origin)) {
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  }
  const user = await currentUser();
  if (!user) return Response.json({ error: "login_required" }, { status: 401 });
  if (!user.emailVerifiedAt && !user.hasOAuthIdentity) return Response.json({ error: "verification_required" }, { status: 403 });
  const ids = z.object({ gameId: z.uuid(), versionId: z.uuid() }).safeParse(await context.params);
  if (!ids.success) return Response.json({ error: "version_not_found" }, { status: 404 });
  const { gameId, versionId } = ids.data;
  const parsed = inputSchema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 422 });
  if (parsed.data.action === "save") {
    const state = await saveVersionDraft(user.id, gameId, versionId, parsed.data.draft);
    if (state === "missing") return Response.json({ error: "version_not_found" }, { status: 404 });
    if (state === "invalid_attachments") return Response.json({ error: state }, { status: 422 });
    return Response.json({ saved: true });
  }
  const source = await versionInput(user.id, gameId, versionId);
  if (!source) return Response.json({ error: "version_not_found" }, { status: 404 });
  const { idea, attachments } = source.original;
  const result = await submitGeneration(user.id, {
    idea, attachments, idempotencyKey: parsed.data.idempotencyKey, analysisId: parsed.data.analysisId,
  }, gameId);
  const status = !result.error ? 202 :
    result.error === "custom_generation_unavailable" ? 403 :
    result.error === "daily_limit" || result.error === "concurrent_limit" ? 429 : 409;
  return Response.json(result, { status });
}
