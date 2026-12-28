import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['scenes/*/tests/**/*.test.ts', 'src/shared/tests/**/*.test.ts'],
  },
})
