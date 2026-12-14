CREATE TYPE "public"."game_visibility" AS ENUM('draft', 'published', 'withdrawn', 'restricted');--> statement-breakpoint
CREATE TYPE "public"."publication_status" AS ENUM('pending', 'checking', 'approved', 'rejected', 'needs_review', 'superseded');--> statement-breakpoint
CREATE TABLE "game_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"manifest_object_key" text NOT NULL,
	"manifest_sha256" text NOT NULL,
	"resource_index" jsonb NOT NULL,
	"runtime_protocol_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_versions_game_id_id_unique" UNIQUE("game_id","id"),
	CONSTRAINT "game_versions_game_version_no_unique" UNIQUE("game_id","version_no"),
	CONSTRAINT "game_versions_version_no_positive" CHECK ("game_versions"."version_no" > 0),
	CONSTRAINT "game_versions_protocol_version_positive" CHECK ("game_versions"."runtime_protocol_version" > 0),
	CONSTRAINT "game_versions_manifest_sha256_format" CHECK ("game_versions"."manifest_sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"visibility" "game_visibility" DEFAULT 'draft' NOT NULL,
	"current_published_version_id" uuid,
	"source_version_id" uuid,
	"publication_revision" integer DEFAULT 0 NOT NULL,
	"published_metadata" jsonb,
	"published_at" timestamp with time zone,
	CONSTRAINT "games_publication_revision_nonnegative" CHECK ("games"."publication_revision" >= 0),
	CONSTRAINT "games_published_version_required" CHECK (
    "games"."visibility" <> 'published' or "games"."current_published_version_id" is not null
  )
);
--> statement-breakpoint
CREATE TABLE "publication_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"submitted_by" uuid NOT NULL,
	"publication_revision" integer NOT NULL,
	"metadata_snapshot" jsonb NOT NULL,
	"status" "publication_status" DEFAULT 'pending' NOT NULL,
	"review_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	CONSTRAINT "publication_requests_revision_nonnegative" CHECK ("publication_requests"."publication_revision" >= 0)
);
--> statement-breakpoint
ALTER TABLE "game_versions" ADD CONSTRAINT "game_versions_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_current_published_version_fk" FOREIGN KEY ("id","current_published_version_id") REFERENCES "public"."game_versions"("game_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_source_version_fk" FOREIGN KEY ("source_version_id") REFERENCES "public"."game_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication_requests" ADD CONSTRAINT "publication_requests_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication_requests" ADD CONSTRAINT "publication_requests_game_version_fk" FOREIGN KEY ("game_id","version_id") REFERENCES "public"."game_versions"("game_id","id") ON DELETE no action ON UPDATE no action;