import { sql } from "drizzle-orm";
import {
  bigint, check, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique,
  uniqueIndex, uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    displayName: text("display_name").notNull(),
    avatarUrl: text("avatar_url"),
    email: text("email"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  },
  (table) => [unique("users_email_unique").on(table.email)],
);

export const gameplayAnalyses = pgTable("gameplay_analyses", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  targetGameId: uuid("target_game_id").references(() => games.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").unique().references(() => generationTasks.id, { onDelete: "cascade" }),
  input: jsonb("input").notNull(),
  attachments: jsonb("attachments").notNull(),
  inputDigest: text("input_digest").notNull(),
  capabilityVersion: integer("capability_version").notNull(),
  status: text("status").notNull().default("pending"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewEvidence: jsonb("review_evidence"),
  rejectionReason: text("rejection_reason"),
  runId: uuid("run_id"),
  modelCalls: integer("model_calls").notNull().default(0),
  spec: jsonb("spec"),
  specDigest: text("spec_digest"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("gameplay_analyses_user_created_idx").on(table.userId, table.createdAt),
  index("gameplay_analyses_status_created_idx").on(table.status, table.createdAt),
  check("gameplay_analyses_status_check", sql`${table.status} in ('pending','needs_review','rejected','failed','ready')`),
]);

export const passwordCredentials = pgTable("password_credentials", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  passwordHash: text("password_hash").notNull(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const adminSessions = pgTable("admin_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const adminLoginAttempts = pgTable("admin_login_attempts", {
  id: integer("id").primaryKey(),
  count: integer("count").notNull(),
  windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull(),
});

export const moderationActions = pgTable("moderation_actions", {
  id: uuid("id").primaryKey().defaultRandom(),
  adminId: text("admin_id").notNull(),
  action: text("action").notNull(),
  targetId: uuid("target_id").notNull(),
  reason: text("reason").notNull(),
  before: text("before").notNull(),
  after: text("after").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const emailTokens = pgTable("email_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  purpose: text("purpose").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
}, (table) => [index("email_tokens_user_purpose_idx").on(table.userId, table.purpose)]);

export const oauthIdentities = pgTable("oauth_identities", {
  provider: text("provider").notNull(),
  subject: text("subject").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
}, (table) => [
  primaryKey({ columns: [table.provider, table.subject] }),
  unique("oauth_identities_user_provider_unique").on(table.userId, table.provider),
]);

export const oauthAttempts = pgTable("oauth_attempts", {
  stateHash: text("state_hash").primaryKey(),
  browserHash: text("browser_hash").notNull(),
  provider: text("provider").notNull(),
  returnTo: text("return_to").notNull(),
  verifier: text("verifier").notNull(),
  nonce: text("nonce").notNull(),
  bindingSessionHash: text("binding_session_hash"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
});

export const gameVisibility = pgEnum("game_visibility", [
  "draft", "published", "withdrawn", "restricted",
]);
export const publicationStatus = pgEnum("publication_status", [
  "pending", "checking", "approved", "rejected", "needs_review", "superseded",
]);

export const games = pgTable("games", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  visibility: gameVisibility("visibility").notNull().default("draft"),
  currentPublishedVersionId: uuid("current_published_version_id"),
  sourceVersionId: uuid("source_version_id"),
  remixSeed: jsonb("remix_seed"),
  publicationRevision: integer("publication_revision").notNull().default(0),
  publishedMetadata: jsonb("published_metadata"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
}, (table) => [
  foreignKey({
    name: "games_current_published_version_fk",
    columns: [table.id, table.currentPublishedVersionId],
    foreignColumns: [gameVersions.gameId, gameVersions.id],
  }),
  foreignKey({
    name: "games_source_version_fk",
    columns: [table.sourceVersionId],
    foreignColumns: [gameVersions.id],
  }),
  check("games_publication_revision_nonnegative", sql`${table.publicationRevision} >= 0`),
  check("games_published_version_required", sql`
    ${table.visibility} <> 'published' or ${table.currentPublishedVersionId} is not null
  `),
]);

export const gameVersions = pgTable("game_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  gameId: uuid("game_id").notNull().references((): AnyPgColumn => games.id),
  attemptId: uuid("attempt_id").notNull().references((): AnyPgColumn => generationAttempts.id),
  versionNo: integer("version_no").notNull(),
  manifestObjectKey: text("manifest_object_key").notNull(),
  manifestSha256: text("manifest_sha256").notNull(),
  resourceIndex: jsonb("resource_index").notNull(),
  generationMode: text("generation_mode", { enum: ["preset", "custom"] }).notNull().default("preset"),
  verification: jsonb("verification"),
  runtimeProtocolVersion: integer("runtime_protocol_version").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("game_versions_game_id_id_unique").on(table.gameId, table.id),
  unique("game_versions_game_version_no_unique").on(table.gameId, table.versionNo),
  unique("game_versions_attempt_unique").on(table.attemptId),
  check("game_versions_version_no_positive", sql`${table.versionNo} > 0`),
  check("game_versions_protocol_version_positive", sql`${table.runtimeProtocolVersion} > 0`),
  check("game_versions_mode_matches_protocol", sql`
    (${table.generationMode} = 'preset' and ${table.runtimeProtocolVersion} = 1)
    or (${table.generationMode} = 'custom' and ${table.runtimeProtocolVersion} = 2)
  `),
  check("game_versions_manifest_sha256_format", sql`${table.manifestSha256} ~ '^[0-9a-f]{64}$'`),
]);

export const gameLikes = pgTable("game_likes", {
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
}, (table) => [primaryKey({ columns: [table.gameId, table.userId] })]);

export const generationDrafts = pgTable("generation_drafts", {
  versionId: uuid("version_id").primaryKey().references(() => gameVersions.id, { onDelete: "cascade" }),
  inputSnapshot: jsonb("input_snapshot").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gameFavorites = pgTable("game_favorites", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.gameId] }),
  index("game_favorites_game_idx").on(table.gameId),
]);

export const gamePlays = pgTable("game_plays", {
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  sessionId: uuid("session_id").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.gameId, table.sessionId] })]);

export const playLaunches = pgTable("play_launches", {
  id: uuid("id").primaryKey(),
  gameId: uuid("game_id").notNull(),
  versionId: uuid("version_id").notNull(),
  sessionId: uuid("session_id"),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  outcome: text("outcome"),
  stage: text("stage"),
}, (table) => [
  foreignKey({ columns: [table.gameId, table.versionId], foreignColumns: [gameVersions.gameId, gameVersions.id] }),
  index("play_launches_requested_idx").on(table.requestedAt),
]);

export const gameReports = pgTable("game_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  gameId: uuid("game_id").notNull(),
  versionId: uuid("version_id").notNull(),
  reporterKey: text("reporter_key").notNull(),
  reason: text("reason").notNull(),
  description: text("description").notNull(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.gameId, table.versionId], foreignColumns: [gameVersions.gameId, gameVersions.id] }),
  unique("game_reports_reporter_version_reason").on(table.reporterKey, table.versionId, table.reason),
  index("game_reports_created_idx").on(table.createdAt),
]);

export const uploadStatus = pgEnum("upload_status", ["pending", "ready", "rejected"]);

export const uploads = pgTable("uploads", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  mediaType: text("media_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  sha256: text("sha256").notNull(),
  status: uploadStatus("status").notNull().default("pending"),
  failureCode: text("failure_code"),
  objectKey: text("object_key"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("uploads_owner_idx").on(table.userId),
  check("uploads_ready_key_required", sql`(${table.status} = 'ready') = (${table.objectKey} is not null)`),
]);

export const publicationRequests = pgTable("publication_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  gameId: uuid("game_id").notNull(),
  versionId: uuid("version_id").notNull(),
  submittedBy: uuid("submitted_by").notNull().references(() => users.id),
  publicationRevision: integer("publication_revision").notNull(),
  metadataSnapshot: jsonb("metadata_snapshot").notNull(),
  status: publicationStatus("status").notNull().default("pending"),
  reviewReason: text("review_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
}, (table) => [
  foreignKey({
    name: "publication_requests_game_version_fk",
    columns: [table.gameId, table.versionId],
    foreignColumns: [gameVersions.gameId, gameVersions.id],
  }),
  check("publication_requests_revision_nonnegative", sql`${table.publicationRevision} >= 0`),
]);

export const generationStatus = pgEnum("generation_status", [
  "pending", "running", "succeeded", "failed",
]);

export const generationTasks = pgTable("generation_tasks", {
  id: uuid("id").defaultRandom().primaryKey(),
  gameId: uuid("game_id").notNull().references(() => games.id),
  submittedBy: uuid("submitted_by").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key").notNull(),
  inputSnapshot: jsonb("input_snapshot").notNull(),
  status: generationStatus("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("generation_tasks_submitter_idempotency_unique").on(table.submittedBy, table.idempotencyKey),
  index("generation_tasks_game_idx").on(table.gameId),
]);

export const generationAttempts = pgTable("generation_attempts", {
  id: uuid("id").defaultRandom().primaryKey(),
  taskId: uuid("task_id").notNull().references(() => generationTasks.id),
  attemptNo: integer("attempt_no").notNull(),
  status: generationStatus("status").notNull().default("pending"),
  stage: text("stage"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  leaseGeneration: integer("lease_generation").notNull().default(0),
  modelCalls: integer("model_calls").notNull().default(0),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  failureCode: text("failure_code"),
}, (table) => [
  unique("generation_attempts_task_attempt_no_unique").on(table.taskId, table.attemptNo),
  uniqueIndex("generation_attempts_active_task_unique")
    .on(table.taskId).where(sql`${table.status} in ('pending', 'running')`),
  check("generation_attempts_attempt_no_positive", sql`${table.attemptNo} > 0`),
  check("generation_attempts_lease_generation_nonnegative", sql`${table.leaseGeneration} >= 0`),
]);

export const agentEvents = pgTable("agent_events", {
  attemptId: uuid("attempt_id").notNull().references(() => generationAttempts.id, { onDelete: "cascade" }),
  seq: integer("seq").notNull(),
  stage: text("stage").notNull(),
  kind: text("kind").notNull(),
  failureCode: text("failure_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.attemptId, table.seq] }),
  check("agent_events_seq_positive", sql`${table.seq} > 0`),
]);

export const inputReviewDecision = pgEnum("input_review_decision", ["allowed", "rejected", "needs_review"]);
export const inputReviews = pgTable("input_reviews", {
  attemptId: uuid("attempt_id").primaryKey().references(() => generationAttempts.id, { onDelete: "cascade" }),
  decision: inputReviewDecision("decision").notNull(),
  reasonCode: text("reason_code").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
}, (table) => [index("input_reviews_decision_idx").on(table.decision, table.createdAt)]);

export const generationStageResults = pgTable("generation_stage_results", {
  attemptId: uuid("attempt_id").notNull().references(() => generationAttempts.id, { onDelete: "cascade" }),
  stage: text("stage").notNull(),
  result: jsonb("result").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.attemptId, table.stage] })]);

export const agentUsage = pgTable("agent_usage", {
  id: uuid("id").primaryKey(),
  attemptId: uuid("attempt_id").references(() => generationAttempts.id, { onDelete: "cascade" }),
  analysisId: uuid("analysis_id").references(() => gameplayAnalyses.id, { onDelete: "cascade" }),
  stage: text("stage").notNull(),
  category: text("category").notNull(),
  model: text("model").notNull(),
  providerRequestId: text("provider_request_id"),
  pricingVersion: text("pricing_version"),
  currency: text("currency").notNull().default("USD"),
  usage: jsonb("usage"),
  estimatedNanodollars: bigint("estimated_nanodollars", { mode: "bigint" }),
  status: text("status").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("agent_usage_attempt_idx").on(table.attemptId),
  index("agent_usage_created_idx").on(table.createdAt),
  index("agent_usage_analysis_idx").on(table.analysisId),
  check("agent_usage_execution_check", sql`num_nonnulls(${table.attemptId}, ${table.analysisId}) = 1`),
]);
