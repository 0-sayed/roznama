import { sql, type SQLWrapper } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import type { Choices } from '../../modules/preferences/choices';
import type {
  DeliveryChannel,
  Target,
} from '../../modules/reminders/contracts';
import type {
  EventType,
  RunMode,
  SourceChangeKind,
  SourceCoverage,
  SourceEvidence,
  SourceId,
  SourceIssue,
  SourceWarning,
} from '../../modules/sources/types';

function time(name: string) {
  return timestamp(name, { withTimezone: true, mode: 'date' });
}

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
    country: text('country'),
  },
  (table) => [
    check('users_country_check', sql`${table.country} ~ '^[A-Z]{2}$'`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    expiresAt: time('expires_at').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (table) => [index('sessions_user_id_idx').on(table.userId)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: time('access_token_expires_at'),
    refreshTokenExpiresAt: time('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('accounts_provider_account_unique').on(
      table.providerId,
      table.accountId,
    ),
    index('accounts_user_id_idx').on(table.userId),
  ],
);

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: time('expires_at').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('verification_identifier_expiry_idx').on(
      table.identifier,
      table.expiresAt,
    ),
  ],
);

export const preferences = pgTable(
  'preferences',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    choices: jsonb('choices').$type<Choices>().notNull(),
    choicesVersion: integer('choices_version').notNull().default(1),
    channel: text('channel', { enum: ['off', 'email', 'push'] })
      .notNull()
      .default('off'),
  },
  (table) => [
    check(
      'preferences_channel_check',
      sql`${table.channel} in ('off', 'email', 'push')`,
    ),
  ],
);

export const calendarFeeds = pgTable('calendar_feeds', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  feedId: uuid('feed_id').notNull().unique(),
  issuedAt: time('issued_at').notNull(),
});

export const onboardingDrafts = pgTable(
  'onboarding_drafts',
  {
    tokenHash: text('token_hash').primaryKey(),
    expiresAt: time('expires_at').notNull(),
    choices: jsonb('choices').$type<Choices>(),
    consumedUserId: text('consumed_user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),
    consumedAt: time('consumed_at'),
  },
  (table) => [index('onboarding_drafts_expiry_idx').on(table.expiresAt)],
);

export const otpRequestLimits = pgTable(
  'otp_request_limits',
  {
    kind: text('kind', { enum: ['email', 'ip', 'draft-ip'] }).notNull(),
    key: text('key').notNull(),
    windowStart: time('window_start').notNull(),
    count: integer('count').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.kind, table.key, table.windowStart] }),
    index('otp_request_limits_window_idx').on(table.windowStart),
  ],
);

export const authSchema = {
  user: users,
  session: sessions,
  account: accounts,
  verification,
};

export const sources = pgTable(
  'sources',
  {
    id: text('id').$type<SourceId>().primaryKey(),
    lastSuccessAt: time('last_success_at'),
    lastAttemptAt: time('last_attempt_at'),
    lastRequestAt: time('last_request_at'),
    blockedUntil: time('blocked_until'),
    coverage: jsonb('coverage').$type<SourceCoverage>().notNull().default({}),
  },
  (table) => [
    check('sources_id_check', sql`${table.id} in ('uqn', 'istitlaa')`),
  ],
);

export const sourceItems = pgTable(
  'source_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sourceId: text('source_id')
      .$type<SourceId>()
      .notNull()
      .references(() => sources.id),
    externalId: text('external_id').notNull(),
    title: text('title').notNull(),
    officialUrl: text('official_url').notNull(),
    taxonomyId: text('taxonomy_id'),
    entity: text('entity'),
    evidence: jsonb('evidence').$type<SourceEvidence>().notNull(),
    lastObservedAt: time('last_observed_at').notNull(),
  },
  (table) => [
    unique('source_items_identity_key').on(table.sourceId, table.externalId),
    index('source_items_observation_idx').on(
      table.sourceId,
      table.lastObservedAt,
    ),
  ],
);

export const events = pgTable(
  'events',
  {
    id: text('id').primaryKey(),
    sourceItemId: uuid('source_item_id')
      .notNull()
      .references(() => sourceItems.id),
    type: text('type').$type<EventType>().notNull(),
    eventDate: date('event_date', { mode: 'string' }).notNull(),
    scheduleVersion: integer('schedule_version').notNull(),
    schedulable: boolean('schedulable').notNull(),
  },
  (table) => [
    unique('events_identity_key').on(table.sourceItemId, table.type),
    check(
      'events_type_check',
      sql`${table.type} in ('publication', 'effective', 'consultation_open', 'consultation_close')`,
    ),
    check('events_version_check', sql`${table.scheduleVersion} > 0`),
    index('events_date_idx').on(table.eventDate),
  ],
);

export const sourceFetchRequests = pgTable(
  'source_fetch_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sourceId: text('source_id')
      .$type<SourceId>()
      .notNull()
      .references(() => sources.id),
    mode: text('mode').$type<RunMode>().notNull(),
    state: text('state')
      .$type<'pending' | 'claimed' | 'succeeded' | 'failed'>()
      .notNull()
      .default('pending'),
    queuedAt: time('queued_at').notNull().defaultNow(),
    claimedAt: time('claimed_at'),
    finishedAt: time('finished_at'),
  },
  (table) => [
    uniqueIndex('source_fetch_requests_active_key')
      .on(table.sourceId)
      .where(sql`${table.state} in ('pending', 'claimed')`),
    index('source_fetch_requests_queue_idx').on(
      table.sourceId,
      table.state,
      table.queuedAt,
    ),
    check(
      'source_fetch_requests_mode_check',
      sql`${table.mode} in ('normal', 'silent')`,
    ),
    check(
      'source_fetch_requests_state_check',
      sql`${table.state} in ('pending', 'claimed', 'succeeded', 'failed')`,
    ),
  ],
);

export const reminderFetchBatches = pgTable(
  'reminder_fetch_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    startedAt: time('started_at').notNull(),
    sealedAt: time('sealed_at'),
    plannedAt: time('planned_at'),
  },
  (table) => [
    index('reminder_batches_unplanned_idx')
      .on(table.startedAt)
      .where(sql`${table.plannedAt} is null`),
  ],
);

export const sourceRuns = pgTable(
  'source_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sourceId: text('source_id')
      .$type<SourceId>()
      .notNull()
      .references(() => sources.id),
    requestId: uuid('request_id').references(() => sourceFetchRequests.id),
    reminderBatchId: uuid('reminder_batch_id').references(
      () => reminderFetchBatches.id,
    ),
    runKey: text('run_key').notNull(),
    attempt: integer('attempt').notNull(),
    scheduledSlot: time('scheduled_slot'),
    trigger: text('trigger')
      .$type<'scheduled' | 'manual' | 'backfill'>()
      .notNull(),
    mode: text('mode').$type<RunMode>().notNull(),
    outcome: text('outcome')
      .$type<
        'running' | 'succeeded' | 'incomplete' | 'failed' | 'interrupted'
      >()
      .notNull(),
    startedAt: time('started_at').notNull(),
    finishedAt: time('finished_at'),
    counts: jsonb('counts')
      .$type<{ items: number; events: number; changes: number }>()
      .notNull()
      .default({ items: 0, events: 0, changes: 0 }),
    warnings: jsonb('warnings').$type<SourceWarning[]>().notNull().default([]),
    issue: text('issue').$type<SourceIssue | 'internal'>(),
  },
  (table) => [
    unique('source_runs_attempt_key').on(
      table.sourceId,
      table.runKey,
      table.attempt,
    ),
    uniqueIndex('source_runs_success_key')
      .on(table.sourceId, table.runKey)
      .where(sql`${table.outcome} = 'succeeded'`),
    uniqueIndex('source_runs_slot_key')
      .on(table.sourceId, table.scheduledSlot)
      .where(
        sql`${table.outcome} = 'succeeded' and ${table.scheduledSlot} is not null`,
      ),
    index('source_runs_recent_idx').on(table.sourceId, table.startedAt),
    index('source_runs_reminder_batch_idx').on(table.reminderBatchId),
    check('source_runs_attempt_check', sql`${table.attempt} > 0`),
    check(
      'source_runs_trigger_check',
      sql`${table.trigger} in ('scheduled', 'manual', 'backfill')`,
    ),
    check('source_runs_mode_check', sql`${table.mode} in ('normal', 'silent')`),
    check(
      'source_runs_outcome_check',
      sql`${table.outcome} in ('running', 'succeeded', 'incomplete', 'failed', 'interrupted')`,
    ),
  ],
);

export const sourceChanges = pgTable(
  'source_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => sourceRuns.id),
    itemId: uuid('item_id')
      .notNull()
      .references(() => sourceItems.id),
    eventId: text('event_id'),
    kind: text('kind').$type<SourceChangeKind>().notNull(),
    factKey: text('fact_key').notNull(),
    oldDate: date('old_date', { mode: 'string' }),
    newDate: date('new_date', { mode: 'string' }),
    oldState: text('old_state'),
    newState: text('new_state'),
    version: integer('version'),
    observedAt: time('observed_at').notNull(),
    silent: boolean('silent').notNull(),
    immediateEligible: boolean('immediate_eligible').notNull(),
  },
  (table) => [
    unique('source_changes_fact_key').on(
      table.runId,
      table.itemId,
      table.factKey,
    ),
    index('source_changes_event_idx').on(table.eventId, table.version),
    check(
      'source_changes_version_check',
      sql`${table.version} is null or ${table.version} > 0`,
    ),
    check(
      'source_changes_silence_check',
      sql`not (${table.silent} and ${table.immediateEligible})`,
    ),
  ],
);

const deliveryStates = [
  'pending',
  'claimed',
  'accepted',
  'superseded',
  'expired',
  'failed',
  'unknown',
] as const;

function deliveryColumns() {
  return {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel', { enum: ['email', 'push'] })
      .$type<DeliveryChannel>()
      .notNull(),
    dueAt: time('due_at').notNull(),
    expiresAt: time('expires_at').notNull(),
    nextAttemptAt: time('next_attempt_at').notNull(),
    state: text('state', { enum: deliveryStates }).notNull().default('pending'),
    claimToken: uuid('claim_token'),
    claimExpiresAt: time('claim_expires_at'),
    preparationFailures: integer('preparation_failures').notNull().default(0),
  };
}

function deliveryConstraints(
  name: string,
  table: {
    state: SQLWrapper;
    claimToken: SQLWrapper;
    claimExpiresAt: SQLWrapper;
    expiresAt: SQLWrapper;
    dueAt: SQLWrapper;
    channel: SQLWrapper;
  },
) {
  return [
    check(
      name + '_state_check',
      sql`${table.state} in ('pending', 'claimed', 'accepted', 'superseded', 'expired', 'failed', 'unknown')`,
    ),
    check(name + '_channel_check', sql`${table.channel} in ('email', 'push')`),
    check(
      name + '_claim_check',
      sql`(${table.state} = 'claimed' and ${table.claimToken} is not null and ${table.claimExpiresAt} is not null) or (${table.state} <> 'claimed' and ${table.claimToken} is null and ${table.claimExpiresAt} is null)`,
    ),
    check(name + '_expiry_check', sql`${table.expiresAt} > ${table.dueAt}`),
  ];
}

export const reminderDeliveries = pgTable(
  'reminder_deliveries',
  {
    ...deliveryColumns(),
    eventId: text('event_id').notNull(),
    scheduleVersion: integer('schedule_version').notNull(),
    leadDays: integer('lead_days').notNull(),
    targetDay: date('target_day', { mode: 'string' }).notNull(),
  },
  (table) => [
    ...deliveryConstraints('reminder_deliveries', table),
    unique('reminder_deliveries_dedup').on(
      table.eventId,
      table.scheduleVersion,
      table.leadDays,
      table.userId,
      table.channel,
    ),
    check(
      'reminder_deliveries_schedule_check',
      sql`${table.scheduleVersion} > 0 and ${table.leadDays} in (1, 3, 7, 14, 30)`,
    ),
    index('reminder_deliveries_user_idx').on(table.userId),
    index('reminder_deliveries_due_idx')
      .on(table.nextAttemptAt)
      .where(sql`${table.state} = 'pending'`),
    index('reminder_deliveries_claim_idx')
      .on(table.claimExpiresAt)
      .where(sql`${table.state} = 'claimed'`),
  ],
);

export const changeDeliveries = pgTable(
  'change_deliveries',
  {
    ...deliveryColumns(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => reminderFetchBatches.id),
    sourceChangeIds: uuid('source_change_ids').array().notNull(),
    eventId: text('event_id').notNull(),
    target: jsonb('target').$type<Target>(),
  },
  (table) => [
    ...deliveryConstraints('change_deliveries', table),
    unique('change_deliveries_dedup').on(table.batchId, table.userId),
    index('change_deliveries_user_idx').on(table.userId),
    index('change_deliveries_due_idx')
      .on(table.nextAttemptAt)
      .where(sql`${table.state} = 'pending'`),
    index('change_deliveries_claim_idx')
      .on(table.claimExpiresAt)
      .where(sql`${table.state} = 'claimed'`),
  ],
);

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    expiresAt: time('expires_at'),
    active: boolean('active').notNull().default(true),
    seenAt: time('seen_at').notNull(),
    generation: integer('generation').notNull().default(1),
  },
  (table) => [
    index('push_subscriptions_owner_idx').on(table.userId, table.active),
    check('push_subscriptions_generation_check', sql`${table.generation} > 0`),
  ],
);

const attemptStates = [
  'started',
  'accepted',
  'retryable',
  'rejected',
  'retired',
  'unknown',
] as const;
export const deliveryAttempts = pgTable(
  'delivery_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reminderId: uuid('reminder_id').references(() => reminderDeliveries.id, {
      onDelete: 'cascade',
    }),
    changeId: uuid('change_id').references(() => changeDeliveries.id, {
      onDelete: 'cascade',
    }),
    testRequestId: uuid('test_request_id'),
    subscriptionId: uuid('subscription_id').references(
      () => pushSubscriptions.id,
      { onDelete: 'cascade' },
    ),
    generation: integer('generation'),
    ordinal: integer('ordinal').notNull(),
    startedAt: time('started_at').notNull(),
    completedAt: time('completed_at'),
    retryAfterAt: time('retry_after_at'),
    state: text('state', { enum: attemptStates }).notNull().default('started'),
    code: text('code'),
    target: jsonb('target').$type<Target>().notNull(),
  },
  (table) => [
    unique('delivery_attempt_test_dedup').on(table.userId, table.testRequestId),
    index('delivery_attempt_reminder_idx').on(table.reminderId),
    index('delivery_attempt_change_idx').on(table.changeId),
    index('delivery_attempt_foreground_idx').on(
      table.userId,
      table.subscriptionId,
      table.generation,
      table.completedAt,
      table.id,
    ),
    check(
      'delivery_attempt_parent_check',
      sql`num_nonnulls(${table.reminderId}, ${table.changeId}, ${table.testRequestId}) = 1`,
    ),
    check(
      'delivery_attempt_ordinal_check',
      sql`${table.ordinal} > 0 and ((${table.subscriptionId} is null and ${table.generation} is null) or (${table.subscriptionId} is not null and ${table.generation} is not null and ${table.generation} > 0))`,
    ),
    check(
      'delivery_attempt_state_check',
      sql`${table.state} in ('started', 'accepted', 'retryable', 'rejected', 'retired', 'unknown') and ((${table.state} = 'started') = (${table.completedAt} is null))`,
    ),
  ],
);

export const dispatchRuns = pgTable(
  'dispatch_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    startedAt: time('started_at').notNull(),
    completedAt: time('completed_at'),
    baselineCompletedAt: time('baseline_completed_at'),
    outcome: text('outcome', { enum: ['running', 'succeeded', 'failed'] })
      .notNull()
      .default('running'),
    counts: jsonb('counts')
      .$type<Record<string, number>>()
      .notNull()
      .default({}),
  },
  (table) => [
    index('dispatch_runs_completed_idx').on(table.completedAt),
    check(
      'dispatch_runs_outcome_check',
      sql`${table.outcome} in ('running', 'succeeded', 'failed')`,
    ),
  ],
);
