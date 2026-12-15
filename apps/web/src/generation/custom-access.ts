export function customGenerationAllowed(userId: string) {
  return process.env.CUSTOM_GENERATION_ENABLED === "true" &&
    (process.env.CUSTOM_GENERATION_ALLOWED_USER_IDS ?? "").split(",").some((id) => id.trim() === userId);
}
