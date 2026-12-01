import { readShellEnv, requireFeatureEnv } from '../server/env/schema';
import { runEntrypoint } from './run';

// Only the production job build defines this constant.
declare const ROZNAMA_LIVE_FETCH: boolean;

const [intent, ...args] = process.argv.slice(2);
if (typeof ROZNAMA_LIVE_FETCH === 'undefined' || !ROZNAMA_LIVE_FETCH) {
  console.error('Live source fetching requires the production job bundle');
  process.exitCode = 1;
} else if (intent !== '--live' || process.env.NODE_ENV !== 'production') {
  console.error('Use --live with the deployed production fetch job');
  process.exitCode = 2;
} else {
  void runEntrypoint(
    {
      kind: 'fetch',
      configure: () => ({
        databaseUrl: readShellEnv(process.env).databaseUrl,
        userAgent: requireFeatureEnv('source', process.env).SOURCE_USER_AGENT,
        fetch: globalThis.fetch,
      }),
    },
    args,
  );
}
