import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { reportLegacyMedia } from './legacy-media-dry-run.mjs';

test('legacy report requires an original digest and provenance, and never mutates or merges', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixel-media-dry-run-'));
  const original = join(root, 'original.bin'), altered = join(root, 'altered.bin');
  await writeFile(original, 'original'); await writeFile(altered, 'altered');
  const hash = createHash('sha256').update('original').digest('hex');
  const report = await reportLegacyMedia([
    { id: 'b', cloudName: 'demo', originalPath: original, attestedOriginalSha256: hash, provenance: 'owner-attested original' },
    { id: 'a', cloudName: 'demo', originalPath: original, attestedOriginalSha256: hash, provenance: 'owner-attested original' },
    { id: 'bad', cloudName: 'demo', originalPath: altered, attestedOriginalSha256: hash, provenance: 'owner-attested original' },
    { id: 'missing' },
  ]);
  assert.equal(report.verified.length, 2); assert.equal(report.unverified.length, 2);
  assert.deepEqual(report.duplicateGroups[0].ids, ['a', 'b']); assert.equal(report.duplicateGroups[0].candidate, 'a');
  assert.equal((await readFile(original)).toString(), 'original');
});
