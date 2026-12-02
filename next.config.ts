import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
} from 'next/constants';
import type { NextConfig } from 'next';

export default function configureNext(phase: string): NextConfig {
  return {
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
    typescript: {
      tsconfigPath:
        phase === PHASE_PRODUCTION_BUILD
          ? 'tsconfig.build.json'
          : 'tsconfig.json',
    },
    output: 'standalone',
    poweredByHeader: false,
    logging: { incomingRequests: { ignore: [/^\/cal(?:[/?]|$)/] } },
    serverExternalPackages: ['pino', 'pg'],
    async headers() {
      return [
        {
          source: '/sw.js',
          headers: [
            { key: 'Cache-Control', value: 'no-cache' },
            { key: 'Service-Worker-Allowed', value: '/' },
            { key: 'Content-Type', value: 'text/javascript; charset=utf-8' },
          ],
        },
      ];
    },
  };
}
