const config = require('../jest.config.cjs');

module.exports = {
  ...config,
  testMatch: ['<rootDir>/test/**/*.e2e-spec.ts'],
  setupFiles: ['<rootDir>/test/setup-e2e.ts'],
};
