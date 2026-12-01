import dgram from 'node:dgram';
import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import { isIP, Socket } from 'node:net';

function deny() {
  throw Object.assign(new Error('Outbound network disabled for source tests'), {
    code: 'ROZNAMA_TEST_NETWORK_BLOCKED',
  });
}

function isLoopback(host) {
  return (
    typeof host === 'string' &&
    (host === '::1' || (host.startsWith('127.') && isIP(host) === 4))
  );
}

const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  // Node's net and TLS helpers also pass their normalized argument array.
  const [first, second] = Array.isArray(args[0]) ? args[0] : args;
  const host =
    typeof first === 'number'
      ? second
      : first && typeof first === 'object' && first.path == null
        ? first.host
        : undefined;
  if (!isLoopback(host)) deny();
  return Reflect.apply(connect, this, args);
};

for (const api of [dns, dns.promises]) {
  const lookup = api.lookup;
  api.lookup = function (host, ...args) {
    if (!isLoopback(host)) deny();
    return Reflect.apply(lookup, this, [host, ...args]);
  };
  for (const target of [api, api.Resolver.prototype]) {
    for (const name of Object.keys(target)) {
      if (
        name.startsWith('resolve') ||
        name === 'reverse' ||
        name === 'lookupService'
      )
        target[name] = deny;
    }
  }
}

for (const name of ['connect', 'send', 'sendto'])
  dgram.Socket.prototype[name] = deny;
syncBuiltinESMExports();
