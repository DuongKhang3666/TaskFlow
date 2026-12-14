import type { Config } from 'jest';

// Unit tests: colocated `*.spec.ts` files under src/ (spec 11.1).
const config: Config = {
  testEnvironment: 'node',
  rootDir: '.',
  roots: ['<rootDir>/src'],
  testRegex: '.*\\.spec\\.ts$',
  moduleFileExtensions: ['ts', 'js', 'json'],
  // Generated Prisma client and NodeNext sources import siblings with a .js suffix.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      { tsconfig: '<rootDir>/tsconfig.json', diagnostics: { ignoreCodes: [151002] } },
    ],
    // @taskflow/shared depends on fractional-indexing, which ships ESM only.
    'fractional-indexing.+\\.js$': [
      'ts-jest',
      { tsconfig: { allowJs: true }, isolatedModules: true },
    ],
  },
  transformIgnorePatterns: [
    '/node_modules/(?!(\\.pnpm/fractional-indexing[^/]*/node_modules/)?fractional-indexing/)',
  ],
  // Coverage gate (WP 3.5): business logic = every service. Controllers, guards and gateways are
  // thin and proven by the e2e suite (which needs a database); generated Prisma code, main.ts and
  // Nest modules hold no logic.
  collectCoverageFrom: [
    'src/**/*.service.ts',
    '!src/generated/**',
    '!src/main.ts',
    '!src/**/*.module.ts',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text-summary', 'lcov'],
  coverageThreshold: {
    global: { statements: 70, branches: 70, functions: 70, lines: 70 },
  },
};

export default config;
