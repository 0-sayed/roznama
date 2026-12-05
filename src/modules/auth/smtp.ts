import nodemailer from 'nodemailer';
import type { Socket } from 'node:net';
import type { optionalAuthProvider } from '../../server/env/schema';
import { emailAddress } from './identity';
import type { LoginCodeTransport } from './email-otp';
import { renderLoginCodeEmail } from './login-code-email';

export type SmtpEnv = NonNullable<
  ReturnType<typeof optionalAuthProvider<'email'>>
>;

const sender = /^\s*(?:([^<>"\r\n]+?)\s*<([^<>\s]+)>|([^<>\s]+))\s*$/;

export function parseSender(value: string) {
  const match = sender.exec(value);
  if (!match) return null;
  const address = emailAddress.safeParse(match[2] ?? match[3]);
  return address.success
    ? { name: match[1] ?? '', address: address.data }
    : null;
}

export function createSmtpRelay(env: SmtpEnv, connection?: Socket) {
  const from = parseSender(env.SMTP_FROM);
  if (!from) throw new Error('Invalid environment: SMTP_FROM');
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
    connection,
  });
  return { transport, from };
}

export function createSmtpTransport(
  env: SmtpEnv,
  appOrigin: string,
): LoginCodeTransport {
  const { transport, from } = createSmtpRelay(env);
  return async ({ email, otp }) => {
    await transport.sendMail({
      from,
      to: email,
      ...renderLoginCodeEmail(otp, appOrigin),
    });
  };
}
