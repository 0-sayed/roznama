import { sql } from 'drizzle-orm';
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

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
});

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

export const sourceRuns = pgTable(
  'source_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sourceId: text('source_id')
      .$type<SourceId>()
      .notNull()
      .references(() => sources.id),
    requestId: uuid('request_id').references(() => sourceFetchRequests.id),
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
