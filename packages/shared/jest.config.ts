import type { Config } from 'jest';

const config: Config = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testRegex: '.*\\.spec\\.ts$',
  moduleFileExtensions: ['ts', 'js', 'json'],
  // Source files import siblings with a `.js` suffix (NodeNext); map them back to the .ts file.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      { tsconfig: '<rootDir>/tsconfig.json', diagnostics: { ignoreCodes: [151002] } },
    ],
    // fractional-indexing ships ESM only.
    'fractional-indexing.+\\.js$': [
      'ts-jest',
      { tsconfig: { allowJs: true }, isolatedModules: true },
    ],
  },
  transformIgnorePatterns: [
    '/node_modules/(?!(\\.pnpm/fractional-indexing[^/]*/node_modules/)?fractional-indexing/)',
  ],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.spec.ts', '!src/**/index.ts'],
  // Same 70 % gate as the API services (WP 3.5).
  coverageThreshold: { global: { statements: 70, branches: 70, functions: 70, lines: 70 } },
  coverageReporters: ['text-summary', 'lcov'],
};

export default config;
