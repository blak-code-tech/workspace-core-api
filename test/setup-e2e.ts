import { randomBytes } from 'node:crypto';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const testDatabase = testDatabaseUrl ? URL.parse(testDatabaseUrl) : null;

if (
  !testDatabase ||
  !['postgres:', 'postgresql:'].includes(testDatabase.protocol) ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(testDatabase.hostname) ||
  !/^\/[a-zA-Z0-9_]+_test$/.test(testDatabase.pathname) ||
  testDatabase.search ||
  testDatabase.hash
) {
  throw new Error(
    'Set TEST_DATABASE_URL to a disposable loopback PostgreSQL database ending in _test, without query parameters.',
  );
}

process.env.DATABASE_URL = testDatabase.href;
process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('base64url');
process.env.JWT_REFRESH_SECRET = randomBytes(32).toString('base64url');
