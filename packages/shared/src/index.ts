import { z } from "zod";

export const serviceIdentitySchema = z.strictObject({
  platform: z.literal("Supernova"),
  service: z.enum(["web", "worker"]),
});

export type ServiceIdentity = z.infer<typeof serviceIdentitySchema>;
