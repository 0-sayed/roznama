import { z } from 'zod';

const installationUuid = z.uuid();
const lifetimeSeconds = 365 * 24 * 60 * 60;

function cookieName(origin: string) {
  return (
    (origin.startsWith('https:') ? '__Host-' : '') + 'roznama-push-installation'
  );
}

export function pushInstallationCookie(origin: string, id: string) {
  const age = id ? lifetimeSeconds : 0;
  const secure = origin.startsWith('https:') ? '; Secure' : '';
  return (
    cookieName(origin) +
    '=' +
    id +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    String(age) +
    secure
  );
}

export async function signOutInstallationId(request: Request, origin: string) {
  const prefix = cookieName(origin) + '=';
  const cookie = request.headers
    .get('cookie')
    ?.split(';')
    .map((value) => value.trim())
    .find((value) => value.startsWith(prefix));
  const saved = installationUuid.safeParse(cookie?.slice(prefix.length));
  if (saved.success) return saved.data;
  if (
    !request.headers
      .get('content-type')
      ?.startsWith('application/x-www-form-urlencoded')
  ) {
    return;
  }
  const form = await request.formData();
  const legacy = installationUuid.safeParse(form.get('installationId'));
  return legacy.success ? legacy.data : undefined;
}
