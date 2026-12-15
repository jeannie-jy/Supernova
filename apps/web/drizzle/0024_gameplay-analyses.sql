CREATE TABLE "gameplay_analyses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"target_game_id" uuid,
	"task_id" uuid,
	"input" jsonb NOT NULL,
	"attachments" jsonb NOT NULL,
	"input_digest" text NOT NULL,
	"capability_version" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reviewed_at" timestamp with time zone,
	"run_id" uuid,
	"model_calls" integer DEFAULT 0 NOT NULL,
	"spec" jsonb,
	"spec_digest" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gameplay_analyses_task_id_unique" UNIQUE("task_id"),
	CONSTRAINT "gameplay_analyses_status_check" CHECK ("gameplay_analyses"."status" in ('pending','needs_review','rejected','failed','ready'))
);
--> statement-breakpoint
ALTER TABLE "gameplay_analyses" ADD CONSTRAINT "gameplay_analyses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gameplay_analyses" ADD CONSTRAINT "gameplay_analyses_target_game_id_games_id_fk" FOREIGN KEY ("target_game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gameplay_analyses" ADD CONSTRAINT "gameplay_analyses_task_id_generation_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."generation_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gameplay_analyses_user_created_idx" ON "gameplay_analyses" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "gameplay_analyses_status_created_idx" ON "gameplay_analyses" USING btree ("status","created_at");