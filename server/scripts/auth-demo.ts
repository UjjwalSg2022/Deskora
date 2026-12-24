/* eslint-disable no-console */
/**
 * Walks through the authentication API the way a browser would, and prints every step.
 * Needs `pnpm services:up` and `pnpm dev`. Run it with `pnpm demo:auth`.
 */
import { createBrowser, runDemo, tokenFromEmail } from './demo-client';

const call = createBrowser();
const email = `demo-${Date.now()}@example.com`;
const password = 'correct horse battery';
const newPassword = 'a different long secret';

runDemo(async () => {
  await call('1. Register', 'POST', '/auth/register', {
    body: { name: 'Demo Person', email, password },
    expect: 202,
  });
  await call('2. Login is refused until the email is verified', 'POST', '/auth/login', {
    body: { email, password },
    expect: 403,
  });
  await call('3. Verify with the emailed link and the password', 'POST', '/auth/verify-email', {
    body: { token: await tokenFromEmail(email, 'Confirm your email'), password },
    expect: 200,
  });
  await call('4. Read my profile with the access token', 'GET', '/auth/me', { expect: 200 });
  await call('5. Refresh', 'POST', '/auth/refresh', { fromApp: true, expect: 200 });
  await call('6. The same request from another website is refused', 'POST', '/auth/refresh', {
    expect: 403,
  });
  await call('7. List my sessions', 'GET', '/auth/sessions', { expect: 200 });
  await call('8. Ask for a password reset', 'POST', '/auth/forgot-password', {
    body: { email },
    expect: 202,
  });
  await call('9. Choose a new password with the emailed link', 'POST', '/auth/reset-password', {
    body: { token: await tokenFromEmail(email, 'Reset your'), password: newPassword },
    expect: 204,
  });
  await call('10. The old session ended with the reset', 'GET', '/auth/me', { expect: 401 });
  await call('11. Log in with the new password', 'POST', '/auth/login', {
    body: { email, password: newPassword },
    expect: 200,
  });
  await call('12. Log out', 'POST', '/auth/logout', { fromApp: true, expect: 204 });
  await call('13. The access token stopped working at once', 'GET', '/auth/me', { expect: 401 });
  console.log('\nAll 13 steps behaved as expected. The emails are at http://localhost:8025');
});
