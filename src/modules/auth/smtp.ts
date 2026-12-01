import nodemailer from 'nodemailer';
import type { optionalAuthProvider } from '../../server/env/schema';
import { emailAddress } from './identity';
import type { LoginCodeTransport } from './email-otp';

type SmtpEnv = NonNullable<ReturnType<typeof optionalAuthProvider<'email'>>>;

export function createSmtpTransport(env: SmtpEnv): LoginCodeTransport {
  const from = emailAddress.safeParse(env.SMTP_FROM);
  if (!from.success) throw new Error('Invalid environment: SMTP_FROM');
  const port = Number(env.SMTP_PORT);
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
  });
  return async ({ email, otp }) => {
    await transport.sendMail({
      from: from.data,
      to: email,
      subject: 'رمز الدخول إلى روزنامة الأنظمة',
      text: 'رمز الدخول: ' + otp,
    });
  };
}
