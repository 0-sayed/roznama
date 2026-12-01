import { requireSession } from '../auth/guards';
import { assertSameOrigin } from '../auth/origin';

export function notificationResponse(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function notificationSession(request: Request, origin: string) {
  if (request.method !== 'GET' && !assertSameOrigin(request, origin))
    return null;
  return requireSession(request.headers);
}

export async function notificationBody(request: Request): Promise<unknown> {
  if (
    !request.headers
      .get('content-type')
      ?.toLowerCase()
      .startsWith('application/json') ||
    !request.body
  ) {
    throw new Error('Invalid notification request');
  }
  const reader = request.body.getReader();
  const bytes = new Uint8Array(4096);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > bytes.length - length) {
        await reader.cancel();
        throw new Error('Invalid notification request');
      }
      bytes.set(value, length);
      length += value.length;
    }
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(
        bytes.subarray(0, length),
      ),
    );
  } finally {
    reader.releaseLock();
  }
}
