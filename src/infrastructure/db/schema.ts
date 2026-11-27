import {
  pgTable,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  doublePrecision,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const investors = pgTable(
  "investors",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    riskProfile: text("risk_profile").notNull(),
    horizon: text("horizon").notNull(),
    profileJson: jsonb("profile_json").notNull(),
    skillsMarkdown: text("skills_markdown").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("investors_slug_idx").on(t.slug)]
);

export const researchThreads = pgTable(
  "research_threads",
  {
    id: text("id").primaryKey(),
    investorId: text("investor_id")
      .notNull()
      .references(() => investors.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: text("status").notNull().default("idle"),
    pinned: boolean("pinned").notNull().default(false),
    turnCount: integer("turn_count").notNull().default(0),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("threads_investor_idx").on(t.investorId)]
);

export const evidenceClaims = pgTable(
  "evidence_claims",
  {
    id: text("id").primaryKey(),
    entityId: text("entity_id").notNull(),
    claimText: text("claim_text").notNull(),
    claimType: text("claim_type").notNull(),
    sourceLineageId: text("source_lineage_id").notNull(),
    sourceUrl: text("source_url").notNull().default(""),
    verificationStatus: text("verification_status").notNull(),
    relevanceScore: doublePrecision("relevance_score").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("claims_entity_idx").on(t.entityId)]
);

export const graphEdges = pgTable(
  "graph_edges",
  {
    id: text("id").primaryKey(),
    sourceEntity: text("source_entity").notNull(),
    targetEntity: text("target_entity").notNull(),
    graphType: text("graph_type").notNull(), // ECONOMIC | QUANTITATIVE | EVENT
    mechanism: text("mechanism").notNull(),
    direction: text("direction").notNull().default("REGIME_DEPENDENT"),
    method: text("method"),
    lag: integer("lag"),
    strength: doublePrecision("strength"),
    pValue: doublePrecision("p_value"),
    fdrAdjustedPValue: doublePrecision("fdr_adjusted_p_value"),
    outOfSamplePassed: boolean("out_of_sample_passed"),
    sourceReference: text("source_reference").notNull().default(""),
    evidenceLineageIds: jsonb("evidence_lineage_ids").notNull().default([]),
    validated: boolean("validated").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("edges_pair_idx").on(t.sourceEntity, t.targetEntity)]
);

export const marketEvents = pgTable(
  "market_events",
  {
    id: text("id").primaryKey(),
    eventType: text("event_type").notNull(),
    title: text("title").notNull(),
    entities: jsonb("entities").notNull().default([]),
    sourceUrl: text("source_url").notNull(),
    abnormalReturnPct: doublePrecision("abnormal_return_pct"),
    eventTime: timestamp("event_time", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("events_time_idx").on(t.eventTime)]
);

export const decisionLedger = pgTable(
  "decision_ledger",
  {
    id: text("id").primaryKey(),
    investorId: text("investor_id")
      .notNull()
      .references(() => investors.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    action: text("action").notNull(),
    expectedDirection: text("expected_direction").notNull(),
    confidence: doublePrecision("confidence").notNull(),
    entryPrice: doublePrecision("entry_price").notNull(),
    horizonDays: integer("horizon_days").notNull(),
    thesis: text("thesis").notNull(),
    keyDrivers: jsonb("key_drivers").notNull().default([]),
    invalidationCondition: text("invalidation_condition").notNull(),
    weightsUsed: jsonb("weights_used").notNull().default({}),
    outcomeStatus: text("outcome_status").notNull().default("open"),
    realizedReturnPct: doublePrecision("realized_return_pct"),
    brierScore: doublePrecision("brier_score"),
    userFeedback: text("user_feedback"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    evaluatedAt: timestamp("evaluated_at", { withTimezone: true }),
  },
  (t) => [index("decisions_investor_idx").on(t.investorId)]
);

export const auditLogs = pgTable("audit_logs", {
  id: text("id").primaryKey(),
  actorRole: text("actor_role").notNull(),
  investorId: text("investor_id"),
  action: text("action").notNull(),
  metadata: jsonb("metadata").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const runSnapshots = pgTable(
  "run_snapshots",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull(),
    threadId: text("thread_id").notNull(),
    investorId: text("investor_id")
      .notNull()
      .references(() => investors.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    marketDataAsOf: text("market_data_as_of"),
    investorProfileAsOf: text("investor_profile_as_of").notNull(),
    modelProvider: text("model_provider").notNull(),
    promptHash: text("prompt_hash").notNull(),
    toolsExecuted: jsonb("tools_executed").notNull().default([]),
    sourceUrls: jsonb("source_urls").notNull().default([]),
    verificationStatus: text("verification_status").notNull(),
    groundingRatePct: doublePrecision("grounding_rate_pct").notNull(),
    criticVerdict: text("critic_verdict"),
    dataQualityWarnings: jsonb("data_quality_warnings").notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("snapshots_investor_idx").on(t.investorId)]
);

export const threadMessages = pgTable(
  "thread_messages",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => researchThreads.id, { onDelete: "cascade" }),
    investorId: text("investor_id").notNull(),
    role: text("role").notNull(),
    payloadJson: jsonb("payload_json").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("messages_thread_idx").on(t.threadId)]
);

export const approvals = pgTable(
  "approvals",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => researchThreads.id, { onDelete: "cascade" }),
    investorId: text("investor_id").notNull(),
    state: text("state").notNull(),
    actionTitle: text("action_title").notNull(),
    payloadJson: jsonb("payload_json").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("approvals_thread_idx").on(t.threadId)]
);

export const playbooks = pgTable("playbooks", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  category: text("category").notNull(),
  description: text("description").notNull(),
  template: text("template").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
