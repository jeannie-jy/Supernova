import { z } from "zod";
import { currentUser } from "../../../../../src/auth/session";
import { retryGeneration } from "../../../../../src/generation/submit";

export async function POST(request: Request, { params }: { params: Promise<{ taskId: string }> }) {
  if (request.headers.get("origin") !== (process.env.APP_ORIGIN ?? new URL(request.url).origin)) {
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  }
  const user = await currentUser();
  if (!user) return Response.json({ error: "login_required" }, { status: 401 });
  if (!user.emailVerifiedAt && !user.hasOAuthIdentity) return Response.json({ error: "verification_required" }, { status: 403 });
  const id = z.uuid().safeParse((await params).taskId);
  if (!id.success) return Response.json({ error: "task_not_found" }, { status: 404 });
  try {
    const result = await retryGeneration(user.id, id.data);
    const status = result.error === "task_not_found" ? 404 :
      result.error === "custom_generation_unavailable" ? 403 :
      result.error === "concurrent_limit" ? 429 : result.error ? 409 : 202;
    return Response.json(result, { status });
  } catch {
    return Response.json({ error: "queue_unavailable" }, { status: 503 });
  }
}
