import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/** Records the README pictures and GIF frames (docs/media/RECORDING.md). Not a test suite. */
export default defineConfig({
  ...base,
  testDir: './media',
  testMatch: '*.media.ts',
  outputDir: './test-results/media',
  preserveOutput: 'always',
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  reporter: 'list',
  use: { ...base.use, trace: 'off' },
});
