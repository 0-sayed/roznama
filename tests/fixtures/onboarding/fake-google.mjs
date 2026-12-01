import { createHash, randomUUID } from 'node:crypto';

export const googleFixtureClientId =
  'roznama-fixture.apps.googleusercontent.com';
export const googleTokenEndpoint = 'https://oauth2.googleapis.com/token';

export function createGoogleFixture() {
  const grants = new Map();
  return {
    authorize(url, profile) {
      const query = new URL(url).searchParams;
      if (
        query.get('client_id') !== googleFixtureClientId ||
        query.get('code_challenge_method') !== 'S256'
      ) {
        throw new Error('Unexpected fixture client or PKCE method');
      }
      const state = query.get('state');
      const challenge = query.get('code_challenge');
      if (!state || !challenge)
        throw new Error('Missing fixture authorization parameters');
      const code = randomUUID();
      const callback = new URL(query.get('redirect_uri'));
      grants.set(code, {
        challenge,
        profile,
        redirectUri: callback.toString(),
      });
      callback.searchParams.set('state', state);
      callback.searchParams.set('code', code);
      return callback;
    },
    async fetch(input, init) {
      const request = new Request(input, init);
      if (request.url !== googleTokenEndpoint || request.method !== 'POST') {
        throw new Error('Unexpected outbound request in fixture');
      }
      const body = new URLSearchParams(await request.text());
      const code = body.get('code');
      const grant = grants.get(code);
      grants.delete(code);
      const verifier = body.get('code_verifier') ?? '';
      const actual = createHash('sha256').update(verifier).digest('base64url');
      if (
        !grant ||
        grant.challenge !== actual ||
        grant.redirectUri !== body.get('redirect_uri')
      ) {
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }
      const header = Buffer.from(
        JSON.stringify({ alg: 'RS256', typ: 'JWT' }),
      ).toString('base64url');
      const payload = Buffer.from(
        JSON.stringify({
          iss: 'https://accounts.google.com',
          aud: googleFixtureClientId,
          exp: Math.floor(Date.now() / 1000) + 600,
          name: 'Fixture',
          ...grant.profile,
        }),
      ).toString('base64url');
      return Response.json({
        access_token: 'fixture-access-token',
        token_type: 'Bearer',
        expires_in: 600,
        id_token: [header, payload, 'fixture'].join('.'),
      });
    },
  };
}
