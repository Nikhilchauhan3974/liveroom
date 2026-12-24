/**
 * Jest runs the real Express app against an in-memory MongoDB — no
 * mocks of our own code. That means a green suite is strong evidence
 * the REST + socket auth actually works, not just that the mocks agree
 * with each other.
 */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/test/**/*.test.ts'],
  testTimeout: 120_000,
  globals: {
    'ts-jest': {
      tsconfig: {
        module: 'commonjs',
        target: 'ES2020',
        esModuleInterop: true,
        strict: true,
        skipLibCheck: true,
      },
    },
  },
};
