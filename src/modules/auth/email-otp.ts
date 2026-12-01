import { createHmac } from 'node:crypto';
import { APIError } from 'better-auth/api';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { logger } from '../../server/logging';

export type LoginCodeTransport = (message: {
  email: string;
  otp: string;
}) => Promise<void>;

export function loginEmailOtp(
  secret: string,
  sendLoginCode: LoginCodeTransport,
) {
  return emailOTP({
    otpLength: 6,
    expiresIn: 600,
    allowedAttempts: 3,
    resendStrategy: 'rotate',
    storeOTP: {
      hash: (code) =>
        Promise.resolve(
          createHmac('sha256', secret)
            .update('roznama:otp:' + code)
            .digest('hex'),
        ),
    },
    async sendVerificationOTP({ email, otp, type }) {
      if (type !== 'sign-in') throw new APIError('BAD_REQUEST');
      try {
        await sendLoginCode({ email, otp });
      } catch {
        logger.warn(
          { event: 'auth.otp_delivery_failed' },
          'Email code delivery failed',
        );
        throw new APIError('INTERNAL_SERVER_ERROR', {
          message: 'Email code delivery failed',
        });
      }
    },
  });
}
