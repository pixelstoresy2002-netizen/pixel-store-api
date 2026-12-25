import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

test('direct apply without method authorization stops before connecting or writing', () => {
  const result = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/provision-approved-lap102.mjs', '--apply'], { encoding: 'utf8', timeout: 15000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Direct method authorization/u);
  assert.equal(result.stdout, '');
});

test('unknown or ambiguous modes fail before database access', () => {
  for (const args of [['--dry-run', '--apply'], ['--dry-run', '--unexpected']]) {
    const result = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/provision-approved-lap102.mjs', ...args], { encoding: 'utf8', timeout: 15000 });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Specify exactly one/u);
    assert.equal(result.stdout, '');
  }
});
