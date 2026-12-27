import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'
import coverageFloors from './coverage-floors.json'

// Runs alone through vitest.build.config.ts; benchmarks are not tests.
const skipped = ['**/*.bench.test.{ts,tsx}', '**/viteProductionBuild.test.ts']
const domTests = ['src/**/*.test.tsx', 'src/test/{components,hooks,store}/**/*.test.ts']

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    pool: 'forks',
    // Components, hooks and stores get a DOM. Everything else runs in plain
    // Node, which starts far faster; a file there that needs a browser says so
    // in its first line: `// @vitest-environment jsdom`
    projects: [
      { extends: true, test: { name: 'node', environment: 'node', include: ['src/**/*.test.ts'], exclude: [...domTests, ...skipped] } },
      { extends: true, test: { name: 'dom', environment: 'jsdom', include: domTests, exclude: skipped } },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'json-summary', 'lcovonly'],
      // Every source file counts, including the ones no test imports.
      include: ['src/**/*.{ts,tsx}'],
      thresholds: {
        ...coverageFloors,
        'src/utils/security.ts': {
          lines: 95,
          functions: 100,
          branches: 100,
          statements: 95,
        },
      },
      exclude: [
        'src/test/**',
        'src/**/*.{test,bench}.{ts,tsx}',
        'src/**/*.d.ts',
      ],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
