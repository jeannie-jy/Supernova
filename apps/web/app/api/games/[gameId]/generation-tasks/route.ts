import { generationRequest } from "../../../../../src/generation/request";

export async function POST(request: Request, { params }: { params: Promise<{ gameId: string }> }) {
  return generationRequest(request, (await params).gameId);
}
