import { z } from "zod";

export const publicationMetadata = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(800),
  tags: z.array(z.string().trim().min(1).max(24)).max(8),
  instructions: z.string().trim().min(1).max(500),
  coverAssetId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).nullable(),
  allowRemix: z.boolean(),
});
