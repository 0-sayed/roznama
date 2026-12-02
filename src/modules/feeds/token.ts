import { createHmac, timingSafeEqual } from 'node:crypto';

const tokenShape =
  /^v1\.([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\.([A-Za-z0-9_-]{43})$/;

function mac(id: string, secret: string) {
  return createHmac('sha256', secret)
    .update('roznama:calendar-feed:v1.' + id)
    .digest();
}

export function signFeedId(id: string, secret: string): string {
  return 'v1.' + id + '.' + mac(id, secret).toString('base64url');
}

export function hasFeedTokenShape(token: string): boolean {
  return tokenShape.exec(token)?.[0] === token;
}

export function verifyFeedToken(token: string, secret: string): string | null {
  const match = tokenShape.exec(token);
  const id = match?.[1];
  const encoded = match?.[2];
  if (!id || !encoded || match[0] !== token) return null;
  const signature = Buffer.from(encoded, 'base64url');
  if (signature.toString('base64url') !== encoded) return null;
  const expected = mac(id, secret);
  return signature.length === expected.length &&
    timingSafeEqual(signature, expected)
    ? id
    : null;
}
