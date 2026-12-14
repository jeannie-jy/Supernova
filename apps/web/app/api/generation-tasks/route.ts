import { generationRequest } from "../../../src/generation/request";

export async function POST(request: Request) {
  return generationRequest(request);
}
