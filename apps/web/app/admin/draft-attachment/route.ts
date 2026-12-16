import { z } from "zod";
import { currentAdmin } from "../../../src/auth/admin-session";
import { draftReviewDetails } from "../../../src/games/governance";
import { readReviewUpload } from "../../../src/uploads/service";

const identifiers = z.object({ analysis: z.uuid(), attachment: z.uuid() });
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "sandbox; default-src 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export async function GET(request: Request) {
  if (!await currentAdmin()) return new Response(null, { status: 404, headers });
  const url = new URL(request.url);
  const ids = identifiers.safeParse(Object.fromEntries(url.searchParams));
  if (!ids.success) return new Response(null, { status: 404, headers });
  const review = await draftReviewDetails(ids.data.analysis);
  const file = review?.attachments.find(({ id }) => id === ids.data.attachment)?.file;
  if (!file) return new Response(null, { status: 404, headers });
  try {
    const bytes = await readReviewUpload(file, AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]));
    if (!bytes) return new Response(null, { status: 404, headers });
    const type = file.mediaType.startsWith("text/") ? "text/plain; charset=utf-8" : file.mediaType;
    const disposition = file.mediaType === "application/pdf" || url.searchParams.has("download") ? "attachment" : "inline";
    const filename = encodeURIComponent(file.filename).replace(/['()*]/g, (char) => "%" + char.charCodeAt(0).toString(16));
    return new Response(Buffer.from(bytes), { headers: {
      ...headers, "Content-Type": type, "Content-Disposition": `${disposition}; filename*=UTF-8''${filename}`,
    } });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
