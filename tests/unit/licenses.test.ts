import { describe, expect, it } from 'vitest';
import { findDeniedLicenses } from '../../scripts/check-licenses.mjs';

describe('package license policy', () => {
  it('allows MIT and LGPL-3.0', () => {
    expect(
      findDeniedLicenses({
        MIT: [{ name: 'mitholder' }],
        'LGPL-3.0': [{ name: 'lgplholder' }],
      }),
    ).toEqual([]);
  });

  it.each([
    'GPL-3.0',
    'GPL-3.0-only',
    'GPL-3.0-or-later',
    'MIT OR AGPL-3.0-only',
  ])('blocks the license %s', (license) => {
    expect(findDeniedLicenses({ [license]: [{ name: 'denied' }] })).toEqual([
      license + ': denied',
    ]);
  });

  it('rejects data outside the pnpm report shape', () => {
    expect(() => findDeniedLicenses(null)).toThrow(
      'Invalid pnpm license report',
    );
    expect(() =>
      findDeniedLicenses({ MIT: [{ versions: ['1.0.0'] }] }),
    ).toThrow('Invalid pnpm license report');
  });
});
