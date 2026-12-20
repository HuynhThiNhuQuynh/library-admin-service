import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      JWT_PUBLIC_KEY_PATH: 'test/fixtures/dev-user-access-public.pem',
      // Khóa theo chiều gọi; mock chấp nhận ADMIN_TO_USER_KEY, test /packages gửi khóa inbound.
      ADMIN_TO_USER_KEY: 'test-internal-key',
      ADMIN_TO_BOOK_KEY: 'test-internal-key',
      ADMIN_TO_BORROW_KEY: 'test-internal-key',
      BORROW_TO_ADMIN_KEY: 'test-internal-key',
      USER_SERVICE_URL: 'http://127.0.0.1:4199',
      BOOK_SERVICE_URL: 'http://127.0.0.1:4199',
      BORROW_SERVICE_URL: 'http://127.0.0.1:4199',
      UPSTREAM_RETRIES: '1',
      INTROSPECT_ENABLED: 'true',
      DB_NAME: 'AdminDB_test',
    },
  },
});
