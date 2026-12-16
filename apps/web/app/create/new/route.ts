import { randomUUID } from "node:crypto";

export function GET() {
  return new Response(null, {
    status: 307,
    headers: {
      Location: `/create?draft=${randomUUID()}`,
      "Cache-Control": "private, no-store",
    },
  });
}
