/** Postgres integration tests. Run with: TEST_DATABASE_URL=postgresql://...fantasy_test... npm run test:integration */
module.exports = {
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.test.json' }] },
  testEnvironment: 'node',
  rootDir: '.',
  testRegex: 'test/integration/.*\\.int-spec\\.ts$',
  globalSetup: '<rootDir>/test/integration/global-setup.ts',
  testTimeout: 60_000,
  maxWorkers: 1,
};
