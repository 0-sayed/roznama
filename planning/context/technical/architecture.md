# Architecture

One Next.js App Router monolith runs on the owner's VPS. It serves the Arabic PWA, auth and feed routes, and `/admin`. PostgreSQL and Drizzle hold application data. Host cron invokes jobs from the same application. [D6–D8, deck pp. 20–21.]

```text
iPhone Home Screen / browser
             | HTTPS
             v
+---------------------- Owner VPS -----------------------+
| Caddy -> Next.js App Router -> PostgreSQL              |
|          PWA, auth, feed, admin, source and send jobs   |
| Host cron -----------^               |                 |
| Daily backup ------------------------+                 |
+--------------------------------------------------------+
       | GET          | sign-in        | delivery
       v              v                v
  UQN + Istitlaa   Google OAuth   Web Push / SMTP relay

  Backup copies -> off-host storage
```

## Modules and data flow

1. UQN and Istitlaa adapters fetch and parse official records. Normalize source IDs, classification, dates, status, and official links. Compare a widget date with the legal clause when establishing effective dates.
2. The ingest module checks source completeness. It writes verified items and changes in transactions and advances each source's last-success time after a complete run. Persist verified data through source errors.
3. An item yields up to two events: publication and effect, or opening and closing. The calendar queries stored events against account preferences. The optional subscription reads the same filtered dates.
4. On a new or revised schedule, the planner updates pending reminder work. A deadline revision records old and new dates, advances the schedule version, and replaces the previous pending reminders. Preference changes recompute pending work for that account.
5. The dispatcher claims due rows with a database lock. It checks date, version, preferences, and channel before delivery. Push and email lead back to the event. Admin reads fetch, parsing, and delivery results.

## Data model

Logical names and key fields for the V1 design. Better Auth owns its auth schema.

| Table | Key columns and constraints |
| --- | --- |
| Auth tables | User ID and normalized email, OAuth account and provider ID, server session and expiry, verification token hash and expiry. |
| `preferences` | `user_id`, source filters and all flags, event types, effect and closing lead times, reminder channel, `updated_at`. One row per account. |
| `source_items` | `id`, `source`, `external_id`, Arabic title, official URL, taxonomy ID and label, entity, source status, comment eligibility, source date strings, source modification and observation times. Unique `(source, external_id)`. |
| `events` | `id`, `source_item_id`, `type`, Gregorian `event_date` as SQL `date`, `schedule_version`, optional effective-date clause and evidence state. Unique `(source_item_id, type)`. Only known dates generate dated events. An unknown effective date attaches its state to the publication record. |
| `source_changes` | Item and event IDs, change kind, old and new date or state, version, detection time. Retains deadline history. |
| `reminder_deliveries` | Event ID, schedule version, lead time, recipient user ID, channel, due time, state, attempts. Unique on the D8 dedupe fields. Daily time and delivery timestamps use `timestamptz`. |
| `change_deliveries` | Source change ID, recipient user ID, channel, due time, state. Unique on change, recipient, and channel. |
| `delivery_attempts` | Reminder or change delivery ID, optional endpoint ID, result, attempted time, safe error code. Stores per-installation delivery progress for retries. |
| `push_subscriptions` | `id`, `user_id`, unique endpoint, encryption keys, last seen time and active state. Supports multiple installations. |
| `calendar_feeds` | `user_id`, random public feed ID, issue time and revocation time. Sign the ID for the feed URL. Present when D13 is enabled. |
| `source_runs` | Source, trigger and mode, start and finish, outcome, counts, and safe diagnostics. Records parse and source errors without storing the raw response. |

## Jobs

| Job | Schedule | Behavior |
| --- | --- | --- |
| Source fetch | 07:30 and 17:30 Asia/Riyadh, plus `/admin` manual trigger | Lock per source across scheduled and manual runs. First load and re-sync run in silent backfill mode. Normal runs record changes and D10 notifications. |
| Reminder dispatcher | Every 15 minutes | Claim due reminder and deadline-change deliveries, deduplicate across overlapping runs, and retry transient failures within the useful window. An ambiguous provider response can still produce a repeat. |
| PostgreSQL backup | Daily | Keep 14 days and copy off the host. Test recovery during handover. |

A reminder offset is a calendar-day rule for a date-only event. D21 sends every reminder at 09:00 Asia/Riyadh on the target day, and «24 ساعة» means the day before closing. See [decisions](../decisions.md).

Evidence: D3–D10 and D13, [deck](../sources/inputs/deck.pdf) pp. 19–21, and the [earlier brief](../sources/inputs/handoff-brief.md) §6 where consistent. Table and column names are implementation choices.
