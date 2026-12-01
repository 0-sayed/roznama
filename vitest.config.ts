import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: [
        'src/server/env/schema.ts',
        'src/server/logging.ts',
        'src/server/db/test-safety.ts',
        'src/jobs/run.ts',
      ],
      thresholds: { branches: 50, functions: 50, lines: 50, statements: 50 },
    },
  },
});
