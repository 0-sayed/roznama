import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
} from 'next/constants';
import type { NextConfig } from 'next';
import './scripts/pilot-robots.mjs';
import { countryDatabasePath } from './src/server/geo/country';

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
    experimental: { optimizePackageImports: ['@phosphor-icons/react'] },
    serverExternalPackages: ['pino', 'pg'],
    outputFileTracingIncludes: { '/**': ['./' + countryDatabasePath] },
    async headers() {
      return [
        {
          source: '/:path*',
          headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
        },
        {
          source: '/',
          headers: [
            { key: 'Cache-Control', value: 'private, no-store, max-age=0' },
          ],
        },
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
