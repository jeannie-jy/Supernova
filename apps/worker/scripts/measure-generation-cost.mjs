import { Pool } from "pg";
import { z } from "zod";

const [people, monthlyFrequency, ...ids] = process.argv.slice(2);
const cohort = z.coerce.number().int().positive().max(1_000_000).parse(people);
const runsPerPerson = z.coerce.number().int().positive().max(1_000_000).parse(monthlyFrequency);
const taskIds = [...new Set(z.array(z.uuid()).parse(ids.filter((id) => !id.startsWith("analysis:"))))];
const analysisIds = [...new Set(z.array(z.uuid()).parse(ids.filter((id) => id.startsWith("analysis:")).map((id) => id.slice(9))))];
if (!taskIds.length && !analysisIds.length) throw new Error("Supply a task ID or analysis:<id>.");
const pool = new Pool({
  host: process.env.DATABASE_HOST,
  database: process.env.POSTGRES_DB,
  user: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
});

const formatAmount = (nano) => {
  const value = BigInt(nano);
  return (value / 1_000_000_000n).toString() + "." + (value % 1_000_000_000n).toString().padStart(9, "0");
};

try {
  const result = await pool.query(`
    select t.id, t.status, coalesce(t.input_snapshot->>'mode','preset') as generation_mode, count(distinct a.id)::int as attempts,
           array_agg(distinct a.status::text) filter (where a.id is not null) as attempt_statuses
    from generation_tasks t left join generation_attempts a on a.task_id=t.id
    where t.id=any($1::uuid[]) group by t.id order by t.id
  `, [taskIds]);
  if (result.rowCount !== taskIds.length) throw new Error("One or more task IDs do not exist.");
  const cost = await pool.query(`
    with sample as (
      select coalesce(a.task_id, ga.task_id) as task_id, ga.id as analysis_id, a.attempt_no, u.stage, u.category, u.model, u.pricing_version, u.currency,
        u.estimated_nanodollars, case
          when u.currency = 'CNY' and u.category = 'moderation'
            and u.estimated_nanodollars is null and u.usage->'requests' = '1'::jsonb then case u.model
              when 'green/comment_detection_pro' then 750000
              when 'green/baselineCheck' then 1500000
            end
        end as green_reference
      from agent_usage u left join generation_attempts a on u.attempt_id=a.id
      left join gameplay_analyses ga on u.analysis_id=ga.id
      where coalesce(a.task_id,ga.task_id)=any($1::uuid[]) or ga.id=any($2::uuid[])
    ), priced as (
      select task_id, analysis_id, attempt_no, stage, category, model, currency,
        case when green_reference is not null then 'green-standard-2026-12-15' else pricing_version end as pricing_version,
        coalesce(estimated_nanodollars, green_reference) as amount
      from sample
    )
    select task_id, analysis_id, attempt_no, stage, category, model, pricing_version, currency,
           count(*)::int as calls,
           count(*) filter (where amount is null)::int as unknown_calls,
           coalesce(sum(amount), 0)::text as nano
    from priced
    group by task_id,analysis_id,attempt_no,stage,category,model,pricing_version,currency
    order by task_id,analysis_id,attempt_no,stage,category,model,pricing_version,currency
  `, [taskIds, analysisIds]);
  const analyses = await pool.query(`
    select ga.id,ga.task_id,ga.status,ga.model_calls,
      (extract(epoch from max(u.created_at)-ga.created_at)*1000)::bigint::text as last_call_offset_ms
    from gameplay_analyses ga left join agent_usage u on u.analysis_id=ga.id
    where ga.task_id=any($1::uuid[]) or ga.id=any($2::uuid[])
    group by ga.id order by ga.id
  `, [taskIds, analysisIds]);
  const timings = await pool.query(`
    with spans as (
      select a.task_id, a.attempt_no, e.stage, e.kind, e.created_at,
        lead(e.kind) over events as next_kind, lead(e.created_at) over events as next_at
      from agent_events e join generation_attempts a on a.id=e.attempt_id
      where a.task_id=any($1::uuid[]) and e.stage in ('build_game','test_game')
      window events as (partition by e.attempt_id,e.stage order by e.seq)
    )
    select task_id, attempt_no, stage, sum(extract(epoch from next_at-created_at)*1000)::bigint::text as elapsed_ms
    from spans where kind='started' and next_kind in ('completed','failed','repairing')
    group by task_id,attempt_no,stage order by task_id,attempt_no,stage
  `, [taskIds]);
  const succeeded = result.rows.filter(({ status }) => status === "succeeded").length;
  const unknownCalls = cost.rows.reduce((sum, { unknown_calls }) => sum + unknown_calls, 0);
  const unfinished = result.rows.filter(({ status }) => status === "pending" || status === "running").length;
  const totals = new Map([["USD", 0n]]);
  for (const { currency, nano } of cost.rows) {
    totals.set(currency, (totals.get(currency) ?? 0n) + BigInt(nano));
  }
  const totalsByCurrency = Object.fromEntries([...totals].map(([currency, total]) => [currency, {
    known: formatAmount(total),
    knownPerSuccess: succeeded ? formatAmount(total / BigInt(succeeded)) : null,
    projectedKnownMonthly: succeeded ? formatAmount(total * BigInt(cohort) * BigInt(runsPerPerson) / BigInt(succeeded)) : null,
  }]));
  console.log(JSON.stringify({
    tasks: result.rows,
    analyses: analyses.rows,
    buildAndTestTimings: timings.rows,
    ledger: cost.rows.map(({ nano, ...row }) => ({
      ...row, known_amount: formatAmount(nano),
      ...(row.currency === "USD" ? { known_usd: formatAmount(nano) } : {}),
    })),
    totalsByCurrency,
    knownUsd: totalsByCurrency.USD.known,
    unknownCalls,
    unfinishedTasks: unfinished,
    successfulTasks: succeeded,
    cohort,
    monthlySuccessesPerPerson: runsPerPerson,
    knownUsdPerSuccess: totalsByCurrency.USD.knownPerSuccess,
    projectedKnownMonthlyUsd: totalsByCurrency.USD.projectedKnownMonthly,
  }, null, 2));
} finally {
  await pool.end();
}
