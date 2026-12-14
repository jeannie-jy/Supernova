BEGIN;
INSERT INTO users (id, display_name)
VALUES ('10000000-0000-4000-8000-000000000001', 'Supernova 示例')
ON CONFLICT (id) DO NOTHING;

INSERT INTO games (id, owner_id)
VALUES ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO generation_tasks (id, game_id, submitted_by, idempotency_key, input_snapshot, status)
VALUES (
  '30000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  'fixed-rule-sample',
  '{"kind":"fixed-rule-sample"}',
  'succeeded'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO generation_attempts (id, task_id, attempt_no, status, stage, started_at, finished_at)
VALUES (
  '40000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  1,
  'succeeded',
  'fixed-rule-sample',
  now(),
  now()
)
ON CONFLICT (id) DO NOTHING;
COMMIT;
