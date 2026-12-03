import { expect, test } from 'vitest';
import { createSmtpRelay } from '../../src/modules/auth/smtp';

const env = {
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '465',
  SMTP_USER: 'fixture',
  SMTP_PASSWORD: 'fixture',
  BETTER_AUTH_SECRET: 'fixture',
};

test('accepts a bare sender address', () => {
  expect(
    createSmtpRelay({ ...env, SMTP_FROM: ' No-Reply@Example.test ' }).from,
  ).toEqual({ name: '', address: 'no-reply@example.test' });
});

test('accepts a display name with the sender address', () => {
  expect(
    createSmtpRelay({ ...env, SMTP_FROM: 'Roznama <no-reply@example.test>' })
      .from,
  ).toEqual({ name: 'Roznama', address: 'no-reply@example.test' });
});

test.each(['missing-address', 'Roznama <missing-address>', 'Roznama'])(
  'rejects an invalid sender %s',
  (value) => {
    expect(() => createSmtpRelay({ ...env, SMTP_FROM: value })).toThrow(
      'Invalid environment: SMTP_FROM',
    );
  },
);
