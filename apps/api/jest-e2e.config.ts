import type { Config } from 'jest';

/**
 * Integration tests: `*.e2e-spec.ts` files under test/, against a real Postgres (spec 11.1).
 * qa-docs adds globalSetup (migrate reset) and the helpers in WP 0.3.
 */
const config: Config = {
  testEnvironment: 'node',
  rootDir: '.',
  roots: ['<rootDir>/test'],
  testRegex: '.*\\.e2e-spec\\.ts$',
  moduleFileExtensions: ['ts', 'js', 'json'],
  // Generated Prisma client and NodeNext sources import siblings with a .js suffix.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      { tsconfig: '<rootDir>/tsconfig.json', diagnostics: { ignoreCodes: [151002] } },
    ],
    'fractional-indexing.+\\.js$': [
      'ts-jest',
      { tsconfig: { allowJs: true }, isolatedModules: true },
    ],
  },
  transformIgnorePatterns: [
    '/node_modules/(?!(\\.pnpm/fractional-indexing[^/]*/node_modules/)?fractional-indexing/)',
  ],
  passWithNoTests: true,
};

export default config;
