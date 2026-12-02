import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import { createPortalGet } from '../modules/sources/http';
import { runSourceFetches } from '../modules/sources/runner';
import { runDispatch } from '../modules/reminders/dispatch';
import type { RunMode } from '../modules/sources/types';
import { closeDb } from '../server/db/client';
import { readShellEnv } from '../server/env/schema';
import { logger, safeFailure } from '../server/logging';
import { requireReleaseSchema } from './release-schema';

type JobKind = 'fetch' | 'dispatch';
type JobExit = 0 | 1 | 2;

interface JobDeps {
  ready(): Promise<void>;
  fetch(mode: RunMode | 'claim-only'): Promise<boolean>;
  dispatch(): Promise<void>;
  close(): Promise<void>;
  log: Pick<Logger, 'info' | 'error'>;
  newRunId(): string;
}

export async function runJob(
  kind: JobKind,
  args: readonly string[],
  deps: JobDeps,
): Promise<JobExit> {
  const silent =
    kind === 'fetch' && args.length === 1 && args[0] === '--silent';
  const claimOnly =
    kind === 'fetch' && args.length === 1 && args[0] === '--claim-only';
  if (args.length && !silent && !claimOnly) {
    deps.log.error(
      { event: 'job.invalid_arguments', job: kind },
      'Unsupported job arguments',
    );
    return 2;
  }

  const mode = claimOnly ? 'claim-only' : silent ? 'silent' : 'normal';
  const fields = {
    job: kind,
    runId: deps.newRunId(),
    mode,
    timeZone: 'Asia/Riyadh',
  };
  deps.log.info({ event: 'job.started', ...fields }, 'Job started');

  let failure: ReturnType<typeof safeFailure> | undefined;
  let databaseReady = false;
  try {
    await deps.ready();
    databaseReady = true;
    if (kind === 'dispatch') await deps.dispatch();
    if (kind === 'fetch' && !(await deps.fetch(mode))) {
      throw new Error('A source did not complete');
    }
  } catch (error) {
    failure = safeFailure(error);
  } finally {
    try {
      await deps.close();
    } catch (error) {
      failure ??= safeFailure(error);
    }
  }

  if (failure) {
    deps.log.error(
      {
        event: 'job.failed',
        ...fields,
        database: databaseReady ? 'ready' : 'unready',
        ...failure,
      },
      'Job failed',
    );
    return 1;
  }
  deps.log.info(
    { event: 'job.finished', ...fields, database: 'ready' },
    'Job finished',
  );
  return 0;
}

interface FetchConfig {
  databaseUrl: string;
  userAgent: string;
  fetch: typeof globalThis.fetch;
}

type Entrypoint =
  { kind: 'dispatch' } | { kind: 'fetch'; configure: () => FetchConfig };

export async function runEntrypoint(
  entry: Entrypoint,
  args = process.argv.slice(2),
): Promise<void> {
  let databaseUrl: string | undefined;
  let config: FetchConfig | undefined;
  process.exitCode = await runJob(entry.kind, args, {
    ready() {
      if (entry.kind === 'fetch') config = entry.configure();
      databaseUrl =
        config?.databaseUrl ?? readShellEnv(process.env).databaseUrl;
      return requireReleaseSchema(databaseUrl);
    },
    async fetch(mode) {
      if (!config) throw new Error('Source runner is not configured');
      const { databaseUrl, userAgent, fetch } = config;
      const result = await runSourceFetches({
        databaseUrl,
        mode: mode === 'silent' ? 'silent' : 'normal',
        intent:
          mode === 'claim-only'
            ? mode
            : mode === 'silent'
              ? 'backfill'
              : 'scheduled',
        now: () => new Date(),
        log: logger,
        getForSource: (source, signal, pacing) =>
          createPortalGet(source, { userAgent, signal, fetch, pacing }),
      });
      return result.ok;
    },
    async dispatch() {
      if (!databaseUrl) throw new Error('Dispatch database unavailable');
      await runDispatch({ databaseUrl, clock: () => new Date(), log: logger });
    },
    close() {
      return databaseUrl ? closeDb(databaseUrl) : Promise.resolve();
    },
    log: logger,
    newRunId: randomUUID,
  });
}
