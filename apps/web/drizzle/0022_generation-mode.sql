ALTER TABLE "game_versions" ADD COLUMN "generation_mode" text DEFAULT 'preset' NOT NULL;--> statement-breakpoint
ALTER TABLE "game_versions" ADD CONSTRAINT "game_versions_mode_matches_protocol" CHECK (
    ("game_versions"."generation_mode" = 'preset' and "game_versions"."runtime_protocol_version" = 1)
    or ("game_versions"."generation_mode" = 'custom' and "game_versions"."runtime_protocol_version" = 2)
  );