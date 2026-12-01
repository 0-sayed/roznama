import { once } from 'node:events';
import { createServer, request } from 'node:http';
import type { PushDial } from '../../../src/modules/reminders/push';

export async function startPushFixture(
  statuses: readonly (number | 'timeout')[],
) {
  const requests: { encoding: string | undefined; body: Buffer }[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const index =
        requests.push({
          encoding: req.headers['content-encoding'],
          body: Buffer.concat(chunks),
        }) - 1;
      const status = statuses[index] ?? 500;
      if (status === 'timeout') return;
      if (status === 429) res.setHeader('Retry-After', '2400');
      res.writeHead(status).end();
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing loopback address');
  const { port } = address;
  const dial: PushDial = (endpoint, details, signal) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port,
          path: endpoint.pathname,
          method: 'POST',
          headers: details.headers,
          signal,
        },
        (res) => {
          res.resume();
          resolve({
            status: res.statusCode ?? 0,
            retryAfter: res.headers['retry-after'],
          });
        },
      );
      req.once('error', reject);
      req.end(details.body);
    });
  return {
    requests,
    dial,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
        server.closeAllConnections();
      }),
  };
}
