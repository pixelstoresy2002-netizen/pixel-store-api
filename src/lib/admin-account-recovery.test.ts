import assert from 'node:assert/strict';
import test from 'node:test';

import { recoverIncompleteAdminAccount } from './admin-account-recovery.ts';

const originalAdminEmails = process.env.ADMIN_EMAILS;

function withAllowlistedAdmin(testBody: () => Promise<void> | void) {
  return async () => {
    process.env.ADMIN_EMAILS = 'admin@example.com';
    try {
      await testBody();
    } finally {
      if (originalAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
      else process.env.ADMIN_EMAILS = originalAdminEmails;
    }
  };
}

test('recovery links exactly one credential account with Better Auth supplied hashing', withAllowlistedAdmin(async () => {
  const calls: string[] = [];
  let linkedAccount: { userId: string; providerId: 'credential'; accountId: string; password: string } | undefined;
  const result = await recoverIncompleteAdminAccount('ADMIN@example.com', 'a-long-password', {
    findUserByEmail: async (email) => {
      calls.push(`find:${email}`);
      return { id: 'user-1', accounts: [] };
    },
    hashPassword: async () => {
      calls.push('hash');
      return 'better-auth-hash';
    },
    linkCredentialAccount: async (input) => {
      linkedAccount = input;
      calls.push('link');
    },
  });

  assert.deepEqual(result, { status: 'RECOVERED' });
  assert.deepEqual(calls, [
    'find:admin@example.com',
    'hash',
    'link',
  ]);
  assert.deepEqual(linkedAccount, {
    userId: 'user-1', providerId: 'credential', accountId: 'user-1', password: 'better-auth-hash',
  });
}));

test('recovery never changes an existing credential account or creates a missing user', withAllowlistedAdmin(async () => {
  let hashed = false;
  let linked = false;
  const dependencies = {
    hashPassword: async () => {
      hashed = true;
      return 'hash';
    },
    linkCredentialAccount: async () => {
      linked = true;
    },
  };

  const existing = await recoverIncompleteAdminAccount('admin@example.com', 'a-long-password', {
    ...dependencies,
    findUserByEmail: async () => ({ id: 'user-1', accounts: [{ providerId: 'credential' }] }),
  });
  const missing = await recoverIncompleteAdminAccount('admin@example.com', 'a-long-password', {
    ...dependencies,
    findUserByEmail: async () => null,
  });

  assert.deepEqual(existing, { status: 'CREDENTIAL_ALREADY_EXISTS' });
  assert.deepEqual(missing, { status: 'USER_NOT_FOUND' });
  assert.equal(hashed, false);
  assert.equal(linked, false);
}));

test('recovery rejects a non-allowlisted email and handles concurrent unique conflicts', withAllowlistedAdmin(async () => {
  await assert.rejects(
    recoverIncompleteAdminAccount('other@example.com', 'a-long-password', {
      findUserByEmail: async () => ({ id: 'user-1', accounts: [] }),
      hashPassword: async () => 'hash',
      linkCredentialAccount: async () => undefined,
    }),
    /not in ADMIN_EMAILS/,
  );

  const result = await recoverIncompleteAdminAccount('admin@example.com', 'a-long-password', {
    findUserByEmail: async () => ({ id: 'user-1', accounts: [] }),
    hashPassword: async () => 'hash',
    linkCredentialAccount: async () => {
      throw { code: 'P2002' };
    },
  });
  assert.deepEqual(result, { status: 'CONCURRENT_RECOVERY' });
}));
