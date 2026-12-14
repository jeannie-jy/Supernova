import { z } from "zod";
import { currentUser } from "../../../../../src/auth/session";
import { completeUpload } from "../../../../../src/uploads/service";

const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = process.env.APP_ORIGIN ?? new URL(request.url).origin;
  if (origin !== request.headers.get("origin")) {
    return Response.json({ error: "invalid_origin" }, { status: 403, headers });
  }
  const user = await currentUser();
  if (!user) return Response.json({ error: "login_required" }, { status: 401, headers });
  const id = z.uuid().safeParse((await params).id);
  const upload = id.success ? await completeUpload(user.id, id.data) : undefined;
  if (!upload) return Response.json({ error: "upload_not_found" }, { status: 404, headers });
  return Response.json(upload, { status: upload.status === "ready" ? 200 : 422, headers });
}
