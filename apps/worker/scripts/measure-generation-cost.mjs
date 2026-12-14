import { Pool } from "pg";
import { z } from "zod";

const [people, monthlyFrequency, ...ids] = process.argv.slice(2);
const cohort = z.coerce.number().int().positive().max(1_000_000).parse(people);
const runsPerPerson = z.coerce.number().int().positive().max(1_000_000).parse(monthlyFrequency);
const taskIds = [...new Set(z.array(z.uuid()).min(1).parse(ids))];
const pool = new Pool({
  host: process.env.DATABASE_HOST,
  database: process.env.POSTGRES_DB,
  user: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
});

const dollar = (nano) => {
  const value = BigInt(nano);
  return (value / 1_000_000_000n).toString() + "." + (value % 1_000_000_000n).toString().padStart(9, "0");
};

try {
  const result = await pool.query(`
    select t.id, t.status, count(distinct a.id)::int as attempts,
           array_agg(distinct a.status::text) filter (where a.id is not null) as attempt_statuses
    from generation_tasks t left join generation_attempts a on a.task_id=t.id
    where t.id=any($1::uuid[]) group by t.id order by t.id
  `, [taskIds]);
  if (result.rowCount !== taskIds.length) throw new Error("One or more task IDs do not exist.");
  const cost = await pool.query(`
    select a.task_id, u.category, u.model, u.pricing_version, u.currency,
           count(*)::int as calls,
           count(*) filter (where u.estimated_nanodollars is null)::int as unknown_calls,
           coalesce(sum(u.estimated_nanodollars), 0)::text as nano
    from generation_attempts a join agent_usage u on u.attempt_id=a.id
    where a.task_id=any($1::uuid[])
    group by a.task_id,u.category,u.model,u.pricing_version,u.currency
    order by a.task_id,u.category,u.model,u.pricing_version,u.currency
  `, [taskIds]);
  if (cost.rows.some(({ currency }) => currency !== "USD")) throw new Error("This report requires USD ledger rows.");
  const total = cost.rows.reduce((sum, { nano }) => sum + BigInt(nano), 0n);
  const succeeded = result.rows.filter(({ status }) => status === "succeeded").length;
  const unknownCalls = cost.rows.reduce((sum, { unknown_calls }) => sum + unknown_calls, 0);
  const unfinished = result.rows.filter(({ status }) => status === "pending" || status === "running").length;
  const forecast = succeeded ? total * BigInt(cohort) * BigInt(runsPerPerson) / BigInt(succeeded) : undefined;
  console.log(JSON.stringify({
    tasks: result.rows,
    ledger: cost.rows.map(({ nano, ...row }) => ({ ...row, known_usd: dollar(nano) })),
    knownUsd: dollar(total),
    unknownCalls,
    unfinishedTasks: unfinished,
    successfulTasks: succeeded,
    cohort,
    monthlySuccessesPerPerson: runsPerPerson,
    knownUsdPerSuccess: succeeded ? dollar(total / BigInt(succeeded)) : null,
    projectedKnownMonthlyUsd: forecast === undefined ? null : dollar(forecast),
  }, null, 2));
} finally {
  await pool.end();
}
