CREATE TYPE "public"."input_review_decision" AS ENUM('allowed', 'rejected', 'needs_review');--> statement-breakpoint
CREATE TABLE "input_reviews" (
	"attempt_id" uuid PRIMARY KEY NOT NULL,
	"decision" "input_review_decision" NOT NULL,
	"reason_code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "input_reviews" ADD CONSTRAINT "input_reviews_attempt_id_generation_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."generation_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "input_reviews_decision_idx" ON "input_reviews" USING btree ("decision","created_at");