import { describe, expect, it } from 'vitest';
import { countryForIp } from '../../src/server/geo/country';

describe('countryForIp', () => {
  it('resolves public IPv4 and IPv6 addresses to an ISO country code', () => {
    expect(countryForIp('212.26.17.1')).toBe('SA');
    expect(countryForIp('8.8.8.8')).toBe('US');
    expect(countryForIp('2001:4860:4860::8888')).toMatch(/^[A-Z]{2}$/);
  });

  it('returns null for private, loopback, malformed, and missing addresses', () => {
    for (const ip of [
      '10.0.0.1',
      '192.168.1.1',
      '127.0.0.1',
      '::1',
      'not-an-ip',
      '',
      null,
      undefined,
    ]) {
      expect(countryForIp(ip)).toBeNull();
    }
  });
});
