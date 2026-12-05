import { SMTPServer } from 'smtp-server';

function decodePart(headers, content) {
  return /^Content-Transfer-Encoding: base64/im.test(headers)
    ? Buffer.from(content, 'base64').toString('utf8')
    : content.replace(/=\r\n/g, '');
}

function plainText(headers, content) {
  const boundary = headers.match(/boundary="?([^";\r\n]+)"?/i)?.[1];
  if (!boundary) return decodePart(headers, content);
  for (const part of content.split('--' + boundary)) {
    const split = part.indexOf('\r\n\r\n');
    const partHeaders = part.slice(0, split);
    if (split > 0 && /^Content-Type: text\/plain/im.test(partHeaders))
      return decodePart(partHeaders, part.slice(split + 4));
  }
  return '';
}

export async function startSmtpFixture(tls, { captureReminders = false } = {}) {
  const reminders = [];
  const captured = new Map();
  const server = new SMTPServer({
    key: tls.key,
    cert: tls.cert,
    onAuth(auth, _session, reply) {
      if (auth.username === 'fixture' && auth.password === 'fixture-password') {
        reply(null, { user: 'fixture' });
      } else {
        reply(new Error('Invalid fixture credentials'));
      }
    },
    onData(stream, session, reply) {
      const chunks = [];
      stream.on('data', (chunk) => chunks.push(chunk));
      stream.on('error', reply);
      stream.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        const separator = raw.indexOf('\r\n\r\n');
        const headers = raw.slice(0, separator);
        const content = raw.slice(separator + 4);
        const otp = plainText(headers, content).match(/^\s*(\d{6})\s*$/m)?.[1];
        if (
          !otp &&
          captureReminders &&
          /^Subject: /im.test(headers) &&
          /^Content-Type: multipart\/alternative/im.test(headers)
        ) {
          reminders.push(raw);
          reply(null, 'Reminder captured by fixture');
          return;
        }
        if (!otp) {
          reply(new Error('Missing fixture code'));
          return;
        }
        for (const { address } of session.envelope.rcptTo)
          captured.set(address, otp);
        reply();
      });
    },
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    reminders,
    port: server.server.address().port,
    take(email) {
      const otp = captured.get(email);
      captured.delete(email);
      return otp;
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
