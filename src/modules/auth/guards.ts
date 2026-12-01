import { emailAddress } from './identity';
import { getRoznamaAuth } from './server';

type AdminSession = { user: { email: string; emailVerified: boolean } } | null;

export function parseAdminAllowlist(input?: string) {
  if (!input?.trim()) return new Set<string>();
  const emails = input.split(',').map((value) => emailAddress.safeParse(value));
  if (emails.some((email) => !email.success)) return new Set<string>();
  return new Set(
    emails.flatMap((email) => (email.success ? [email.data] : [])),
  );
}

export function isAdmin(session: AdminSession, allowlist: ReadonlySet<string>) {
  if (!session?.user.emailVerified) return false;
  const email = emailAddress.safeParse(session.user.email);
  return email.success && allowlist.has(email.data);
}

export async function requireSession(
  headers: Headers,
  auth = getRoznamaAuth(),
) {
  if (!auth) return null;
  const session = await auth.api.getSession({ headers });
  return session?.user.emailVerified ? session : null;
}

export async function requireAdmin(
  headers: Headers,
  allowlist = parseAdminAllowlist(process.env.ADMIN_EMAIL_ALLOWLIST),
  auth = getRoznamaAuth(),
) {
  const session = await requireSession(headers, auth);
  return isAdmin(session, allowlist) ? session : null;
}
