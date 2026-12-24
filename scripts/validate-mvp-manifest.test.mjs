import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { validateManifest } from './validate-mvp-manifest.mjs';

const fixture = JSON.parse((await readFile(new URL('../data/mvp-demo-manifest.json', import.meta.url), 'utf8')).replace(/^\uFEFF/, ''));
test('manifest is labeled synthetic, uses production product validator and rejects duplicate or invalid identities', () => {
  assert.deepEqual([validateManifest(fixture).products, validateManifest(fixture).databaseWrites], [2, 0]);
  assert.throws(() => validateManifest({ ...fixture, products: [...fixture.products, fixture.products[0]] }), /Duplicate products slug/);
  assert.throws(() => validateManifest({ ...fixture, kind: 'production' }));
  assert.throws(() => validateManifest({ ...fixture, products: [{ ...fixture.products[0], priceUsdCents: -1 }] }));
  assert.throws(() => validateManifest({ ...fixture, media: [{ url: 'https://example.test/image' }] }));
});
test('provisioning utility refuses apply without opening any database', () => {
  const run = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/validate-mvp-manifest.mjs', '--apply'], { encoding: 'utf8' });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Only --dry-run is supported/);
});
