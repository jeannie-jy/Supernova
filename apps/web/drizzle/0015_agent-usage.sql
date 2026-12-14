CREATE TABLE "agent_usage" (
	"id" uuid PRIMARY KEY NOT NULL,
	"attempt_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"category" text NOT NULL,
	"model" text NOT NULL,
	"provider_request_id" text,
	"pricing_version" text,
	"currency" text DEFAULT 'USD' NOT NULL,
	"usage" jsonb,
	"estimated_nanodollars" bigint,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_usage" ADD CONSTRAINT "agent_usage_attempt_id_generation_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."generation_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_usage_attempt_idx" ON "agent_usage" USING btree ("attempt_id");--> statement-breakpoint
CREATE INDEX "agent_usage_created_idx" ON "agent_usage" USING btree ("created_at");