import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { lt, sql } from 'drizzle-orm';
import type { getDb } from '../../server/db/client';
import { otpRequestLimits } from '../../server/db/schema';
import { emailAddress } from './identity';

const clientIpHeader = 'x-roznama-client-ip';
const windowMs = 15 * 60 * 1000;

function normalizeIp(value: string) {
  if (value.includes('%')) return undefined;
  const family = isIP(value);
  if (family === 4) return value;
  if (family !== 6) return undefined;
  const normalized = new URL('http://[' + value + ']').hostname.slice(1, -1);
  const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(normalized);
  if (!mapped?.[1] || !mapped[2]) return normalized;
  const left = Number.parseInt(mapped[1], 16);
  const right = Number.parseInt(mapped[2], 16);
  return [left >> 8, left & 255, right >> 8, right & 255].join('.');
}

export function clientIp(headers: Headers, local: boolean) {
  const value = headers.get(clientIpHeader);
  return value ? normalizeIp(value) : local ? '127.0.0.1' : undefined;
}

class RateExceeded extends Error {}

export function createOtpRateLimiter(
  db: ReturnType<typeof getDb>,
  secret: string,
  clock = () => new Date(),
) {
  async function reserveOtpSend(email: string, ip: string) {
    const normalizedEmail = emailAddress.safeParse(email);
    const normalizedIp = normalizeIp(ip);
    if (!normalizedEmail.success || !normalizedIp) return false;
    const windowStart = new Date(
      Math.floor(clock().getTime() / windowMs) * windowMs,
    );
    const buckets = [
      { kind: 'email', value: normalizedEmail.data, max: 3 },
      { kind: 'ip', value: normalizedIp, max: 15 },
    ] as const;
    try {
      await db.transaction(async (tx) => {
        for (const { kind, value, max } of buckets) {
          const key = createHmac('sha256', secret)
            .update('roznama:otp-rate:' + kind + ':' + value)
            .digest('hex');
          const result = await tx
            .insert(otpRequestLimits)
            .values({ kind, key, windowStart, count: 1 })
            .onConflictDoUpdate({
              target: [
                otpRequestLimits.kind,
                otpRequestLimits.key,
                otpRequestLimits.windowStart,
              ],
              set: { count: sql`${otpRequestLimits.count} + 1` },
              setWhere: lt(otpRequestLimits.count, max),
            })
            .returning({ count: otpRequestLimits.count });
          if (!result.length) throw new RateExceeded();
        }
        await tx
          .delete(otpRequestLimits)
          .where(
            lt(
              otpRequestLimits.windowStart,
              new Date(Date.now() - 4 * windowMs),
            ),
          );
      });
      return true;
    } catch (error) {
      if (error instanceof RateExceeded) return false;
      throw error;
    }
  }
  return { reserveOtpSend };
}
