import { APIError } from 'better-auth/api';
import { emailAddress } from './identity';

export function googleProvider(configuration: {
  clientId: string;
  clientSecret: string;
}) {
  return {
    ...configuration,
    mapProfileToUser(profile: { email?: string; email_verified?: boolean }) {
      const email = emailAddress.safeParse(profile.email);
      if (profile.email_verified !== true || !email.success) {
        throw new APIError('UNAUTHORIZED', {
          message: 'Google verification required',
        });
      }
      return { email: email.data, emailVerified: true };
    },
  };
}
