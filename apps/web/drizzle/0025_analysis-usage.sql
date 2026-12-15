ALTER TABLE "agent_usage" ALTER COLUMN "attempt_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_usage" ADD COLUMN "analysis_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_usage" ADD CONSTRAINT "agent_usage_analysis_id_gameplay_analyses_id_fk" FOREIGN KEY ("analysis_id") REFERENCES "public"."gameplay_analyses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_usage_analysis_idx" ON "agent_usage" USING btree ("analysis_id");--> statement-breakpoint
ALTER TABLE "agent_usage" ADD CONSTRAINT "agent_usage_execution_check" CHECK (num_nonnulls("agent_usage"."attempt_id", "agent_usage"."analysis_id") = 1);