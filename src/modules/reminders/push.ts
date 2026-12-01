import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import webPush from 'web-push';
import type { ProviderResult, SendPolicy, Target } from './contracts';
import { buildPushPayload } from './payload';
import { pushEndpoint } from './push-endpoint';
import type { PushEnv } from './push-env';

const restricted = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  restricted.addSubnet(address, prefix);
for (const [address, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  restricted.addSubnet(address, prefix, 'ipv6');
}
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

export function publicPushAddress(address: string) {
  const version = isIP(address);
  if (version === 4) return !restricted.check(address);
  return (
    version === 6 &&
    globalV6.check(address, 'ipv6') &&
    !restricted.check(address, 'ipv6')
  );
}

type RequestDetails = ReturnType<typeof webPush.generateRequestDetails>;
interface PushResponse {
  status: number;
  retryAfter?: string;
}
export type PushDial = (
  endpoint: URL,
  details: RequestDetails,
  signal: AbortSignal,
) => Promise<PushResponse>;
interface PushCredentials {
  endpoint: string;
  p256dh: string;
  auth: string;
}

class PushLookupExpired extends Error {}

async function lookupPushAddresses(hostname: string, signal: AbortSignal) {
  if (signal.aborted) throw new PushLookupExpired();
  let onAbort: (() => void) | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      reject(new PushLookupExpired());
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([lookup(hostname, { all: true }), deadline]);
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}

async function dialPublicPush(
  endpoint: URL,
  details: RequestDetails,
  signal: AbortSignal,
): Promise<PushResponse> {
  // No second lookup is performed. TLS still authenticates the original hostname.
  const resolved = await lookupPushAddresses(endpoint.hostname, signal);
  if (
    !resolved.length ||
    resolved.some(({ address }) => !publicPushAddress(address))
  ) {
    throw new Error('Unsafe push destination');
  }
  if (signal.aborted) throw new PushLookupExpired();
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: resolved[0]?.address,
        port: 443,
        servername: endpoint.hostname,
        path: endpoint.pathname + endpoint.search,
        method: details.method,
        headers: { ...details.headers, host: endpoint.hostname },
        agent: false,
        signal,
      },
      (res) => {
        resolve({
          status: res.statusCode ?? 0,
          retryAfter: res.headers['retry-after'],
        });
        res.destroy();
      },
    );
    req.once('error', reject);
    req.end(details.body);
  });
}

function retryAfterDate(input: string | undefined, now: Date) {
  if (!input) return undefined;
  const ms = /^\d{1,9}$/u.test(input)
    ? now.getTime() + Number(input) * 1000
    : Date.parse(input);
  return Number.isFinite(ms) && ms > now.getTime() ? new Date(ms) : undefined;
}

export function createPushSender(
  env: PushEnv,
  dial: PushDial = dialPublicPush,
) {
  return async (
    installation: PushCredentials,
    target: Target,
    policy: SendPolicy,
  ): Promise<ProviderResult> => {
    const lifetime = policy.deadline.getTime() - policy.now.getTime();
    if (lifetime <= 0) return { state: 'rejected', code: 'expired' };
    let endpoint: URL;
    let details: RequestDetails;
    try {
      endpoint = pushEndpoint(installation.endpoint);
      const payload = buildPushPayload(policy.origin, target, policy.id);
      details = webPush.generateRequestDetails(
        {
          endpoint: endpoint.href,
          keys: { p256dh: installation.p256dh, auth: installation.auth },
        },
        JSON.stringify(payload),
        {
          TTL: Math.max(
            0,
            Math.floor(
              ((policy.expiresAt ?? policy.deadline).getTime() -
                policy.now.getTime()) /
                1000,
            ),
          ),
          topic: payload.notification.tag,
          vapidDetails: env,
        },
      );
    } catch {
      return { state: 'rejected', code: 'invalid_push' };
    }

    try {
      const signal = AbortSignal.timeout(Math.min(8000, lifetime));
      const result = await dial(endpoint, details, signal);
      const { status } = result;
      if (status >= 200 && status < 300)
        return { state: 'accepted', code: 'push_accepted' };
      if (status === 404 || status === 410)
        return {
          state: 'retired',
          code: status === 404 ? 'push_404' : 'push_410',
        };
      if (status === 429 || status >= 500)
        return {
          state: 'retryable',
          code: status === 429 ? 'push_429' : 'push_5xx',
          retryAfterAt: retryAfterDate(result.retryAfter, policy.now),
        };
      return { state: 'rejected', code: 'push_rejected' };
    } catch (error) {
      if (error instanceof PushLookupExpired)
        return { state: 'retryable', code: 'push_dns_timeout' };
      if (error instanceof Error && error.message === 'Unsafe push destination')
        return { state: 'rejected', code: 'unsafe_endpoint' };
      const code =
        error instanceof Error && 'code' in error ? error.code : undefined;
      if (
        typeof code === 'string' &&
        ['EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH'].includes(
          code,
        )
      ) {
        return { state: 'retryable', code: 'push_connect' };
      }
      return { state: 'unknown', code: 'push_unacknowledged' };
    }
  };
}
