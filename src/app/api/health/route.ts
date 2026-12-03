import { probeDb } from '@/server/db/client';
import { getServerEnv } from '@/server/env/next';
import { logger, requestId, safeFailure } from '@/server/logging';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  const id = requestId(request.headers.get('x-request-id'));
  const headers = { 'x-request-id': id, 'Cache-Control': 'no-store' };
  const buildRevision = process.env.ROZNAMA_REVISION ?? '';
  const revision = /^[a-f0-9]{40}$/.test(buildRevision) ? buildRevision : null;
  try {
    await probeDb(getServerEnv().databaseUrl);
    logger.info(
      { event: 'http.health', requestId: id, database: 'ready' },
      'Database ready',
    );
    return Response.json(
      { status: 'ok', database: 'ready', revision },
      { status: 200, headers },
    );
  } catch (error) {
    logger.warn(
      {
        event: 'http.health',
        requestId: id,
        database: 'unready',
        ...safeFailure(error),
      },
      'Database unready',
    );
    return Response.json(
      { status: 'unavailable', database: 'unready', revision },
      { status: 503, headers },
    );
  }
}
