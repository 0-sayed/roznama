import { probeDb } from '@/server/db/client';
import { getServerEnv } from '@/server/env/next';
import { logger, requestId, safeFailure } from '@/server/logging';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  const id = requestId(request.headers.get('x-request-id'));
  const headers = { 'x-request-id': id, 'Cache-Control': 'no-store' };
  try {
    await probeDb(getServerEnv().databaseUrl);
    logger.info(
      { event: 'http.health', requestId: id, database: 'ready' },
      'Database ready',
    );
    return Response.json(
      { status: 'ok', database: 'ready' },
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
      { status: 'unavailable', database: 'unready' },
      { status: 503, headers },
    );
  }
}
