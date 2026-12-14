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

const formatAmount = (nano) => {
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
    with sample as (
      select a.task_id, u.category, u.model, u.pricing_version, u.currency,
        u.estimated_nanodollars, case
          when u.currency = 'CNY' and u.category = 'moderation'
            and u.estimated_nanodollars is null and u.usage->'requests' = '1'::jsonb then case u.model
              when 'green/comment_detection_pro' then 750000
              when 'green/baselineCheck' then 1500000
            end
        end as green_reference
      from generation_attempts a join agent_usage u on u.attempt_id=a.id
      where a.task_id=any($1::uuid[])
    ), priced as (
      select task_id, category, model, currency,
        case when green_reference is not null then 'green-standard-2026-12-15' else pricing_version end as pricing_version,
        coalesce(estimated_nanodollars, green_reference) as amount
      from sample
    )
    select task_id, category, model, pricing_version, currency,
           count(*)::int as calls,
           count(*) filter (where amount is null)::int as unknown_calls,
           coalesce(sum(amount), 0)::text as nano
    from priced
    group by task_id,category,model,pricing_version,currency
    order by task_id,category,model,pricing_version,currency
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
