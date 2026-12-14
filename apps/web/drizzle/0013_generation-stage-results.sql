CREATE TABLE "generation_stage_results" (
	"attempt_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "generation_stage_results_attempt_id_stage_pk" PRIMARY KEY("attempt_id","stage")
);
--> statement-breakpoint
ALTER TABLE "generation_stage_results" ADD CONSTRAINT "generation_stage_results_attempt_id_generation_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."generation_attempts"("id") ON DELETE cascade ON UPDATE no action;