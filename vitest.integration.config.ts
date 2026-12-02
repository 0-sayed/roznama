import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/integration/**/*.integration.test.ts'],
    // Integration files share the test database and the delivery advisory lock.
    fileParallelism: false,
  },
});
