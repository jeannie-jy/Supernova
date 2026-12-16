import { z } from "zod";

export const versionScreenshotKey = (attemptId: string, digest: string) => `private/custom-screenshot/${attemptId}/${digest}.png`;
export const legacyCoverKey = (gameId: string, versionId: string) => `games/${gameId}/versions/${versionId}/cover.png`;

export const publicationMetadata = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(800),
  instructions: z.string().trim().min(1).max(500),
  coverAssetId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).nullable(),
  allowRemix: z.boolean(),
});
