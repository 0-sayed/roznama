import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import { createPortalGet } from '../modules/sources/http';
import { runSourceFetches } from '../modules/sources/runner';
import type { RunMode } from '../modules/sources/types';
import { closeDb, probeDb } from '../server/db/client';
import { readShellEnv, requireFeatureEnv } from '../server/env/schema';
import { logger, safeFailure } from '../server/logging';

type JobKind = 'fetch' | 'dispatch';
type JobExit = 0 | 1 | 2;

interface JobDeps {
  ready(): Promise<void>;
  fetch(mode: RunMode): Promise<boolean>;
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
  if (args.length && !silent) {
    deps.log.error(
      { event: 'job.invalid_arguments', job: kind },
      'Unsupported job arguments',
    );
    return 2;
  }

  const fields = {
    job: kind,
    runId: deps.newRunId(),
    mode: silent ? 'silent' : 'normal',
    timeZone: 'Asia/Riyadh',
  };
  deps.log.info({ event: 'job.started', ...fields }, 'Job started');

  let failure: ReturnType<typeof safeFailure> | undefined;
  let databaseReady = false;
  try {
    await deps.ready();
    databaseReady = true;
    if (kind === 'fetch' && !(await deps.fetch(silent ? 'silent' : 'normal'))) {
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

export async function runEntrypoint(kind: JobKind): Promise<void> {
  let databaseUrl: string | undefined;
  let userAgent: string | undefined;
  process.exitCode = await runJob(kind, process.argv.slice(2), {
    ready() {
      if (kind === 'fetch') {
        if (process.env.NODE_ENV !== 'production')
          throw new Error('Source fetching requires the production runner');
        userAgent = requireFeatureEnv('source', process.env).SOURCE_USER_AGENT;
      }
      databaseUrl = readShellEnv(process.env).databaseUrl;
      return probeDb(databaseUrl);
    },
    async fetch(mode) {
      if (!databaseUrl || !userAgent)
        throw new Error('Source runner is not configured');
      const identity = userAgent;
      const result = await runSourceFetches({
        databaseUrl,
        mode,
        now: () => new Date(),
        log: logger,
        getForSource: (source, signal) =>
          createPortalGet(source, { userAgent: identity, signal }),
      });
      return result.ok;
    },
    close() {
      return databaseUrl ? closeDb(databaseUrl) : Promise.resolve();
    },
    log: logger,
    newRunId: randomUUID,
  });
}
