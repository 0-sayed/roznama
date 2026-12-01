import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import { closeDb, probeDb } from '../server/db/client';
import { readShellEnv } from '../server/env/schema';
import { logger, safeFailure } from '../server/logging';

type JobKind = 'fetch' | 'dispatch';
type JobExit = 0 | 1 | 2;

interface JobDeps {
  ready(): Promise<void>;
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
  try {
    await deps.ready();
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
      { event: 'job.failed', ...fields, database: 'unready', ...failure },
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
  process.exitCode = await runJob(kind, process.argv.slice(2), {
    ready() {
      databaseUrl = readShellEnv(process.env).databaseUrl;
      return probeDb(databaseUrl);
    },
    close() {
      return databaseUrl ? closeDb(databaseUrl) : Promise.resolve();
    },
    log: logger,
    newRunId: randomUUID,
  });
}
