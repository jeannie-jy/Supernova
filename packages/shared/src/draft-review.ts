import { z } from "zod";

export const draftReviewEvidence = z.array(z.object({
  source: z.enum(["idea", "purpose", "document", "transcript", "image"]),
  attachmentId: z.uuid().optional(),
  excerpt: z.string().max(360).optional(),
})).max(12);
