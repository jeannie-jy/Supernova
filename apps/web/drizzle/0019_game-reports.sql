CREATE TABLE "game_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"reporter_key" text NOT NULL,
	"reason" text NOT NULL,
	"description" text NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_reports_reporter_version_reason" UNIQUE("reporter_key","version_id","reason")
);
--> statement-breakpoint
ALTER TABLE "game_reports" ADD CONSTRAINT "game_reports_game_id_version_id_game_versions_game_id_id_fk" FOREIGN KEY ("game_id","version_id") REFERENCES "public"."game_versions"("game_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "game_reports_created_idx" ON "game_reports" USING btree ("created_at");