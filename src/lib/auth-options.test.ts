import assert from 'node:assert/strict';
import test from 'node:test';
import { getCookies } from 'better-auth/cookies';

import type { PrismaClient } from '../generated/prisma/client';

import { createSharedAuthOptions } from './auth-options.ts';

test('shared auth options load outside Next and preserve the Admin security policy', () => {
  const original = {
    secret: process.env.BETTER_AUTH_SECRET,
    url: process.env.BETTER_AUTH_URL,
    emails: process.env.ADMIN_EMAILS,
    origins: process.env.ADMIN_ALLOWED_ORIGINS,
  };
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-bytes-long';
  process.env.BETTER_AUTH_URL = 'http://localhost:3000';
  process.env.ADMIN_EMAILS = 'admin@example.com';
  process.env.ADMIN_ALLOWED_ORIGINS = 'http://localhost:3001, http://localhost:3002';

  try {
    const options = createSharedAuthOptions({} as PrismaClient, { disableSignUp: false });
    assert.equal(options.emailAndPassword.enabled, true);
    assert.equal(options.emailAndPassword.disableSignUp, false);
    assert.equal(options.emailAndPassword.minPasswordLength, 10);
    assert.equal(options.emailAndPassword.maxPasswordLength, 128);
    assert.equal(options.advanced.cookiePrefix, 'pixel-store-admin');
    assert.equal(options.advanced.useSecureCookies, process.env.NODE_ENV === 'production');
    assert.deepEqual(options.trustedOrigins, ['http://localhost:3001', 'http://localhost:3002']);
    assert.deepEqual(options.advanced.defaultCookieAttributes, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
    assert.deepEqual(options.plugins, []);
  } finally {
    if (original.secret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = original.secret;
    if (original.url === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = original.url;
    if (original.emails === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = original.emails;
    if (original.origins === undefined) delete process.env.ADMIN_ALLOWED_ORIGINS;
    else process.env.ADMIN_ALLOWED_ORIGINS = original.origins;
  }
});

test('production Better Auth session cookie remains secure, host-only, HttpOnly and SameSite Lax', () => {
  const keys = ['NODE_ENV', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL', 'ADMIN_EMAILS', 'ADMIN_ALLOWED_ORIGINS'] as const;
  const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  Object.assign(process.env, {
    NODE_ENV: 'production',
    BETTER_AUTH_SECRET: 'test-secret-at-least-thirty-two-bytes-long',
    BETTER_AUTH_URL: 'https://api.example.test',
    ADMIN_EMAILS: 'admin@example.test',
    ADMIN_ALLOWED_ORIGINS: 'https://admin.example.test,http://localhost:3001',
  });
  try {
    const options = createSharedAuthOptions({} as PrismaClient);
    const session = getCookies(options).sessionToken;
    assert.equal(session.name, '__Secure-pixel-store-admin.session_token');
    assert.equal(session.attributes.httpOnly, true);
    assert.equal(session.attributes.secure, true);
    assert.equal(session.attributes.sameSite, 'lax');
    assert.equal(session.attributes.path, '/');
    assert.equal(session.attributes.domain, undefined);
    assert.deepEqual(options.trustedOrigins, ['https://admin.example.test', 'http://localhost:3001']);
  } finally {
    for (const key of keys) {
      if (original[key] === undefined) Reflect.deleteProperty(process.env, key);
      else Reflect.set(process.env, key, original[key]);
    }
  }
});
