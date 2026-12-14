CREATE TYPE "public"."generation_status" AS ENUM('pending', 'running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TABLE "generation_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"attempt_no" integer NOT NULL,
	"status" "generation_status" DEFAULT 'pending' NOT NULL,
	"stage" text,
	"lease_expires_at" timestamp with time zone,
	"lease_generation" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"failure_code" text,
	CONSTRAINT "generation_attempts_task_attempt_no_unique" UNIQUE("task_id","attempt_no"),
	CONSTRAINT "generation_attempts_attempt_no_positive" CHECK ("generation_attempts"."attempt_no" > 0),
	CONSTRAINT "generation_attempts_lease_generation_nonnegative" CHECK ("generation_attempts"."lease_generation" >= 0)
);
--> statement-breakpoint
CREATE TABLE "generation_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" uuid NOT NULL,
	"submitted_by" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"input_snapshot" jsonb NOT NULL,
	"status" "generation_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "generation_tasks_submitter_idempotency_unique" UNIQUE("submitted_by","idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "game_versions" ADD COLUMN "attempt_id" uuid;--> statement-breakpoint
ALTER TABLE "generation_attempts" ADD CONSTRAINT "generation_attempts_task_id_generation_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."generation_tasks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generation_tasks" ADD CONSTRAINT "generation_tasks_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generation_tasks" ADD CONSTRAINT "generation_tasks_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "generation_attempts_active_task_unique" ON "generation_attempts" USING btree ("task_id") WHERE "generation_attempts"."status" in ('pending', 'running');--> statement-breakpoint
CREATE INDEX "generation_tasks_game_idx" ON "generation_tasks" USING btree ("game_id");--> statement-breakpoint
INSERT INTO "generation_tasks" ("id", "game_id", "submitted_by", "idempotency_key", "input_snapshot", "status", "created_at")
SELECT v."id", v."game_id", g."owner_id", 'legacy-version:' || v."id",
  jsonb_build_object('kind', 'legacy-version', 'versionId', v."id"), 'succeeded', v."created_at"
FROM "game_versions" v JOIN "games" g ON g."id" = v."game_id";--> statement-breakpoint
INSERT INTO "generation_attempts" ("id", "task_id", "attempt_no", "status", "stage", "started_at", "finished_at")
SELECT "id", "id", 1, 'succeeded', 'legacy-version', "created_at", "created_at"
FROM "game_versions";--> statement-breakpoint
UPDATE "game_versions" SET "attempt_id" = "id";--> statement-breakpoint
ALTER TABLE "game_versions" ALTER COLUMN "attempt_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "game_versions" ADD CONSTRAINT "game_versions_attempt_id_generation_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."generation_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_versions" ADD CONSTRAINT "game_versions_attempt_unique" UNIQUE("attempt_id");
