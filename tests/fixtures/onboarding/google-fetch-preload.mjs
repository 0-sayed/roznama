import { googleTokenEndpoint } from './fake-google.mjs';

const nativeFetch = globalThis.fetch;
const control = process.env.ROZNAMA_FIXTURE_ORIGIN;
const key = process.env.ROZNAMA_FIXTURE_KEY;
if (!control || !key || new URL(control).hostname !== '127.0.0.1') {
  throw new Error('Missing isolated auth fixture');
}

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  if (request.url === googleTokenEndpoint) {
    return nativeFetch(control + '/google/token', {
      method: 'POST',
      headers: {
        'x-fixture-key': key,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: await request.text(),
    });
  }
  const url = new URL(request.url);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error(
      'External fetch is disabled in the onboarding browser fixture',
    );
  }
  return nativeFetch(input, init);
};
