import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

/** Report only: an owner-attested original file must match a recorded original digest. */
export async function reportLegacyMedia(items) {
  if (!Array.isArray(items)) throw new Error('Expected an array of media entries.');
  const seen = new Set(), verified = [], unverified = [];
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || seen.has(item.id)) throw new Error('Each entry needs a unique media ID.');
    seen.add(item.id);
    if (!item.originalPath || !/^[0-9a-f]{64}$/u.test(item.attestedOriginalSha256 ?? '') || !item.provenance || !/^[a-z0-9_-]+$/iu.test(item.cloudName ?? '')) {
      unverified.push({ id: item.id, reason: 'missing original file, digest, cloud scope or provenance' }); continue;
    }
    try {
      const bytes = await readFile(item.originalPath);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      if (sha256 !== item.attestedOriginalSha256) { unverified.push({ id: item.id, reason: 'original digest mismatch' }); continue; }
      verified.push({ id: item.id, cloudName: item.cloudName, sha256, provenance: item.provenance });
    } catch { unverified.push({ id: item.id, reason: 'original file unavailable' }); }
  }
  const byDigest = new Map();
  for (const item of verified) { const scope = `${item.cloudName}:${item.sha256}`; byDigest.set(scope, [...(byDigest.get(scope) ?? []), item.id]); }
  const duplicateGroups = [...byDigest.values()].filter((group) => group.length > 1).map((ids) => ({ ids: ids.sort(), candidate: ids.sort()[0], policy: 'candidate only; no automatic merge or backfill' }));
  return { verified, unverified, duplicateGroups, limitation: 'Provenance and original-digest attestations require owner review; transformed delivery bytes are not proof of original content.' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw new Error('Usage: node scripts/legacy-media-dry-run.mjs <local-input.json>');
  const input = JSON.parse(await readFile(process.argv[2], 'utf8'));
  process.stdout.write(`${JSON.stringify(await reportLegacyMedia(input.items), null, 2)}\n`);
}
