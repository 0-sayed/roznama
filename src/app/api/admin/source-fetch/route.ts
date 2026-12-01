import { z } from 'zod';
import { requireAdmin } from '../../../../modules/auth/guards';
import { enqueueSourceFetch } from '../../../../modules/sources/repository';
import { getDb } from '../../../../server/db/client';
import { readShellEnv } from '../../../../server/env/schema';
import { logger } from '../../../../server/logging';

const schema = z.strictObject({
  source: z.enum(['uqn', 'istitlaa']),
  mode: z.enum(['normal', 'silent']).default('normal'),
});

async function readInput(request: Request): Promise<unknown> {
  if (
    request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
    'application/json'
  )
    return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let input = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(input + decoder.decode()) as unknown;
      size += value.byteLength;
      if (size > 1024) {
        await reader.cancel();
        return null;
      }
      input += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { appOrigin, databaseUrl } = readShellEnv(process.env);
    if (
      request.headers.get('origin') !== appOrigin ||
      !(await requireAdmin(request.headers))
    ) {
      return Response.json({ error: 'forbidden' }, { status: 403 });
    }
    const input = schema.safeParse(await readInput(request));
    if (!input.success)
      return Response.json({ error: 'invalid_request' }, { status: 400 });
    const result = await enqueueSourceFetch(getDb(databaseUrl), input.data);
    return result.status === 'conflict'
      ? Response.json({ error: 'mode_conflict' }, { status: 409 })
      : Response.json({ requestId: result.requestId }, { status: 202 });
  } catch {
    logger.error(
      { event: 'source.enqueue_failed' },
      'Source request could not be queued',
    );
    return Response.json({ error: 'unavailable' }, { status: 503 });
  }
}
