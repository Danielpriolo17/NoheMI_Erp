/** Pruebas de invariantes SQL contra PostgreSQL real. Lee DATABASE_URL / DATABASE_ADMIN_URL de packages/db/.env */
module.exports = {
  testEnvironment: 'node',
  setupFiles: ['dotenv/config'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }] },
  testMatch: ['<rootDir>/test/**/*.spec.ts'],
  testTimeout: 20000,
};