import { isIPv4 } from 'node:net';

export function authOrigin(value: string) {
  const url = URL.parse(value);
  const hostname = url?.hostname;
  const protocol = url?.protocol;
  const loopback =
    hostname === 'localhost' ||
    hostname === '[::1]' ||
    (hostname?.startsWith('127.') && isIPv4(hostname));
  if (
    value !== url?.origin ||
    (protocol !== 'https:' && !(protocol === 'http:' && loopback))
  ) {
    throw new Error('Invalid authentication origin');
  }
  return value;
}

export function assertSameOrigin(request: Request, appOrigin: string) {
  return request.headers.get('origin') === appOrigin;
}
