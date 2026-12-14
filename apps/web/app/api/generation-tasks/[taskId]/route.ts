import { z } from "zod";
import { generationProgress, progressCursor } from "../../../../src/generation/progress";
import { currentUser } from "../../../../src/auth/session";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request, { params }: { params: Promise<{ taskId: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "login_required" }, { status: 401, headers });
  const taskId = z.uuid().safeParse((await params).taskId);
  const url = new URL(request.url);
  const cursor = progressCursor.safeParse({
    attempt: url.searchParams.get("attempt"), after: url.searchParams.get("after"),
  });
  const progress = taskId.success ? await generationProgress(user.id, taskId.data, cursor.data) : undefined;
  if (!progress) return Response.json({ error: "task_not_found" }, { status: 404, headers });
  return Response.json(progress, { headers });
}
