// Pruebas unitarias (src, *.spec.ts) y e2e (test, *.e2e.spec.ts).
// Las e2e usan PostgreSQL y Redis REALES configurados en apps/api/.env
const preset = require('../../packages/config/jest.preset.js');

// Dependencias publicadas solo como ESM que Jest (CJS) debe transpilar en Node 22.
const ESM = ['path-to-regexp', 'cookie'];

module.exports = {
  ...preset,
  transform: { '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }] },
  transformIgnorePatterns: [`node_modules/(?!(\\.pnpm/)?(${ESM.join('|')}))`],
  setupFiles: ['dotenv/config', 'reflect-metadata'],
  testMatch: ['<rootDir>/src/**/*.spec.ts', '<rootDir>/test/**/*.spec.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.spec.ts', '!src/main.ts', '!src/**/*.module.ts'],
  // Inactiva los usuarios creados por las e2e para que no aparezcan en la aplicación
  globalTeardown: '<rootDir>/test/support/teardown.js',
  testTimeout: 30000,
};