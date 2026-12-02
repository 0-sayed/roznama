import { renderCalendar } from '../../../modules/feeds/ical';
import { readFeedEvents } from '../../../modules/feeds/repository';
import {
  hasFeedTokenShape,
  verifyFeedToken,
} from '../../../modules/feeds/token';
import { getDb } from '../../../server/db/client';
import { readShellEnv, requireFeatureEnv } from '../../../server/env/schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const privateHeaders = {
  'cache-control': 'private, no-store',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  const token = file.endsWith('.ics') ? file.slice(0, -4) : '';
  if (!hasFeedTokenShape(token))
    return new Response(null, { status: 404, headers: privateHeaders });
  try {
    const { CALENDAR_FEED_SECRET } = requireFeatureEnv('feed', process.env);
    const id = verifyFeedToken(token, CALENDAR_FEED_SECRET);
    if (!id)
      return new Response(null, { status: 404, headers: privateHeaders });
    const { databaseUrl } = readShellEnv(process.env);
    const events = await getDb(databaseUrl).transaction(
      (tx) => readFeedEvents(tx, id),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    if (!events)
      return new Response(null, { status: 404, headers: privateHeaders });
    return new Response(renderCalendar(events), {
      headers: {
        ...privateHeaders,
        'content-type': 'text/calendar; charset=utf-8',
      },
    });
  } catch {
    return new Response(null, { status: 503, headers: privateHeaders });
  }
}
