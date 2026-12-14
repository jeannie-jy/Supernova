import { currentUser } from "../../../src/auth/session";
import { registerUpload, registrationSchema } from "../../../src/uploads/service";

const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const origin = process.env.APP_ORIGIN ?? new URL(request.url).origin;
  if (origin !== request.headers.get("origin") || !request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "invalid_request" }, { status: 403, headers });
  }
  const user = await currentUser();
  if (!user) return Response.json({ error: "login_required" }, { status: 401, headers });
  const input = registrationSchema.safeParse(await request.json().catch(() => undefined));
  if (!input.success) return Response.json({ error: "invalid_upload" }, { status: 400, headers });

  const upload = await registerUpload(user.id, input.data);
  if ("error" in upload) {
    return Response.json(upload, { status: upload.error === "file_too_large" ? 413 : 415, headers });
  }
  return Response.json(upload, { status: 201, headers });
}
