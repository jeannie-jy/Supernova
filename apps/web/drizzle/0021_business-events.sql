CREATE TABLE "play_launches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"game_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"session_id" uuid,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"outcome" text,
	"stage" text
);
--> statement-breakpoint
ALTER TABLE "play_launches" ADD CONSTRAINT "play_launches_game_id_version_id_game_versions_game_id_id_fk" FOREIGN KEY ("game_id","version_id") REFERENCES "public"."game_versions"("game_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "play_launches_requested_idx" ON "play_launches" USING btree ("requested_at");
--> statement-breakpoint
CREATE VIEW business_events AS
SELECT CASE WHEN a.attempt_no=1 THEN 'generation_submitted' ELSE 'generation_retried' END AS event,
       coalesce(a.started_at,t.created_at) AS at, a.id AS source_id, t.game_id, t.id AS task_id,
       a.id AS attempt_id, NULL::uuid AS version_id, NULL::uuid AS session_id, NULL::text AS detail
FROM generation_attempts a JOIN generation_tasks t ON t.id=a.task_id
UNION ALL
SELECT 'generation_' || a.status, a.finished_at, a.id, t.game_id, t.id, a.id, v.id, NULL, NULL
FROM generation_attempts a JOIN generation_tasks t ON t.id=a.task_id
LEFT JOIN game_versions v ON v.attempt_id=a.id WHERE a.finished_at IS NOT NULL
UNION ALL
SELECT 'publish_requested', created_at, id, game_id, NULL, NULL, version_id, NULL, NULL FROM publication_requests
UNION ALL
SELECT 'publish_completed', reviewed_at, id, game_id, NULL, NULL, version_id, NULL, status::text
FROM publication_requests WHERE reviewed_at IS NOT NULL
UNION ALL
SELECT CASE WHEN session_id IS NULL THEN 'preview_started' ELSE 'play_requested' END,
       requested_at, id, game_id, NULL, NULL, version_id, session_id, NULL FROM play_launches
UNION ALL
SELECT CASE WHEN outcome='ready' THEN 'play_ready' ELSE 'play_failed' END,
       finished_at, id, game_id, NULL, NULL, version_id, session_id, concat_ws(':',stage,outcome)
FROM play_launches WHERE finished_at IS NOT NULL
UNION ALL
SELECT 'report_submitted', created_at, id, game_id, NULL, NULL, version_id, NULL, reason FROM game_reports
UNION ALL
SELECT 'report_closed', closed_at, id, game_id, NULL, NULL, version_id, NULL, NULL FROM game_reports WHERE closed_at IS NOT NULL
UNION ALL
SELECT 'moderation_decided', created_at, target_id, NULL, NULL, NULL, NULL, NULL, action FROM moderation_actions;
