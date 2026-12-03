import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createConnection, type Socket } from 'node:net';
import { createSmtpRelay, parseSender, type SmtpEnv } from '../auth/smtp';
import { emailAddress } from '../auth/identity';
import type { ProviderResult, SendPolicy, Target } from './contracts';
import { targetHref } from './payload';

function escapeHtml(input: string) {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function createReminderEmailSender(env: SmtpEnv) {
  const validFrom = parseSender(env.SMTP_FROM) !== null;
  return async (
    recipient: string,
    target: Target,
    policy: SendPolicy,
  ): Promise<ProviderResult> => {
    const to = emailAddress.safeParse(recipient);
    if (!to.success) return { state: 'rejected', code: 'invalid_email' };
    if (!validFrom) return { state: 'retryable', code: 'smtp_config' };
    const remaining = policy.deadline.getTime() - policy.now.getTime();
    if (remaining <= 0) return { state: 'rejected', code: 'expired' };
    const href = targetHref(policy.origin, target.eventId);
    const signal = AbortSignal.timeout(Math.min(8000, remaining));
    let socket: Socket | undefined;
    let connected = false;
    try {
      socket = createConnection({
        host: env.SMTP_HOST,
        port: Number(env.SMTP_PORT),
        signal,
      });
      await once(socket, 'connect', { signal });
      connected = true;
      const { transport, from } = createSmtpRelay(env, socket);
      try {
        const hash = createHash('sha256').update(policy.id).digest('hex');
        const info = await transport.sendMail({
          signal,
          from,
          to: to.data,
          subject: target.title,
          text: target.body + '\n\n' + href,
          html:
            '<div lang="ar" dir="rtl"><p>' +
            escapeHtml(target.body) +
            '</p><a href="' +
            escapeHtml(href) +
            '">افتح روزنامتي</a></div>',
          messageId: '<' + hash + '@' + new URL(policy.origin).hostname + '>',
        });
        return info.accepted.some((address) => address === to.data)
          ? { state: 'accepted', code: 'smtp_accepted' }
          : { state: 'rejected', code: 'smtp_rejected' };
      } finally {
        transport.close();
      }
    } catch (error) {
      const response =
        error instanceof Error && 'responseCode' in error
          ? error.responseCode
          : undefined;
      if (typeof response === 'number' && response >= 500)
        return { state: 'rejected', code: 'smtp_rejected' };
      if (typeof response === 'number' && response >= 400)
        return { state: 'retryable', code: 'smtp_temporary' };
      if (!connected) return { state: 'retryable', code: 'smtp_connect' };
      if (
        (error instanceof Error &&
          'timeoutType' in error &&
          error.timeoutType === 'GREETING_TIMEOUT') ||
        (signal.aborted &&
          Number(env.SMTP_PORT) !== 465 &&
          socket?.bytesRead === 0)
      )
        return { state: 'retryable', code: 'smtp_greeting' };
      return { state: 'unknown', code: 'smtp_unacknowledged' };
    } finally {
      socket?.destroy();
    }
  };
}
