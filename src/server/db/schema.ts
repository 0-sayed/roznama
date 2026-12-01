import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

import type { Choices } from '../../modules/preferences/choices';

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
