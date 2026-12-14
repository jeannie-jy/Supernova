import { sql } from "drizzle-orm";
import { db } from "../db";

export async function governanceMetrics() {
  const { rows: [result] } = await db.execute<{
    generations: number; succeeded: number; generation_ms: number | null; repaired: number;
    approved: number; rejected: number; play_ready: number; play_failed: number; report_ms: number | null;
  }>(sql`
    with period as (select now() - interval '30 days' as start),
    attempts as (
      select * from generation_attempts where finished_at >= (select start from period)
    )
    select
      (select count(*)::int from attempts) as generations,
      (select count(*)::int from attempts where status='succeeded') as succeeded,
      (select avg(extract(epoch from (finished_at-started_at))*1000)::float8 from attempts) as generation_ms,
      (select count(*)::int from attempts a where exists (
        select 1 from generation_stage_results s where s.attempt_id=a.id and s.stage='test_game:1'
      )) as repaired,
      (select count(*)::int from publication_requests where status='approved' and reviewed_at >= (select start from period)) as approved,
      (select count(*)::int from publication_requests where status='rejected' and reviewed_at >= (select start from period)) as rejected,
      (select count(*)::int from play_launches where session_id is not null and outcome='ready' and requested_at >= (select start from period)) as play_ready,
      (select count(*)::int from play_launches where session_id is not null and outcome <> 'ready' and requested_at >= (select start from period)) as play_failed,
      (select avg(extract(epoch from (closed_at-created_at))*1000)::float8 from game_reports where closed_at >= (select start from period)) as report_ms
  `);
  return result;
}

export async function traceBusinessEvents(id: string) {
  const { rows } = await db.execute<{ event: string; at: Date; source_id: string; detail: string | null }>(sql`
    select event, at, source_id, detail from business_events
    where ${id}::uuid in (source_id, game_id, task_id, attempt_id, version_id, session_id)
    order by at desc, event limit 50
  `);
  return rows;
}
