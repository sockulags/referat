import { defineConfig } from 'vitest/config'

// Never collected by npm test, even if credentials are present.
export default defineConfig({
  test: {
    include: ['src/main/evaluation/*.eval.ts'],
    environment: 'node',
    testTimeout: 16 * 60_000
  }
})
