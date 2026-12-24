import assert from 'node:assert/strict';
import test from 'node:test';
import { buildIdentity } from './build-identity.ts';

test('build identity accepts only a full provider commit and never invents one', () => {
  assert.deepEqual(buildIdentity('AB'.repeat(20)), { commit: 'ab'.repeat(20), source: 'VERCEL_GIT_COMMIT_SHA' });
  for (const value of [undefined, '', 'abcdef0', 'z'.repeat(40), '0'.repeat(41)]) assert.equal(buildIdentity(value).commit, null);
});
