import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('blocks outbound Node socket, fetch, DNS and UDP calls while allowing literal loopback', () => {
  const script = `
    import assert from 'node:assert/strict';
    import { once } from 'node:events';
    import { createServer } from 'node:http';
    import { connect, Socket } from 'node:net';
    import { lookup, Resolver } from 'node:dns';
    import { createSocket } from 'node:dgram';
    const blocked = { code: 'ROZNAMA_TEST_NETWORK_BLOCKED' };
    assert.throws(() => connect(80, '192.0.2.1'), blocked);
    assert.throws(() => new Socket().connect({ port: 80, host: '192.0.2.1' }), blocked);
    assert.throws(() => lookup('example.test', () => {}), blocked);
    assert.throws(() => new Resolver().resolve4('example.test', () => {}), blocked);
    const udp = createSocket('udp4');
    assert.throws(() => udp.send(Buffer.from('fixture'), 53, '192.0.2.1'), blocked);
    await assert.rejects(fetch('http://192.0.2.1'), (error) => error.cause?.code === blocked.code);
    const server = createServer((request, response) => response.end('fixture'));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const response = await fetch('http://127.0.0.1:' + server.address().port);
      assert.equal(await response.text(), 'fixture');
    } finally {
      server.close();
      await once(server, 'close');
    }
    console.log('offline guard passed');
  `;
  const output = execFileSync(
    'bash',
    [
      'scripts/test-source-offline.sh',
      '--',
      process.execPath,
      '--input-type=module',
      '-e',
      script,
    ],
    { encoding: 'utf8', timeout: 5000 },
  );
  expect(output.trim()).toBe('offline guard passed');
});
