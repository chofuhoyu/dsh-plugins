import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.spec.ts', 'tests/**/*.spec.tsx', 'tests/**/*.spec.mjs'],
    environment: 'node',
    testTimeout: 20_000,
  },
})
