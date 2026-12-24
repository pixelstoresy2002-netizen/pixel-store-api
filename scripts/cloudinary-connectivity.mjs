import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import { cloudinaryTransport, mediaConfig, uploadManagedMedia } from '../src/lib/media-upload-core.ts';

// A one-pixel PNG used only to verify the provider, never catalog content.
const testImage = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==', 'base64'));
const expectedCloud = 'eg8a5nuc';

export async function runConnectivityCheck({ config, id, saveReceipt, transport, checkUrl }) {
  if (!config || config.cloudName !== expectedCloud) return { kind: 'unconfigured' };
  let receipt;
  const result = await uploadManagedMedia(testImage, 'image/png', config, {
    reserve: async ({ publicId }) => {
      receipt = { kind: 'cloudinary-connectivity-test', publicId, status: 'PENDING', createdAt: new Date().toISOString() };
      // Persist the public ID before contacting the provider, so uncertain uploads can be reconciled.
      await saveReceipt(receipt, true);
      return { kind: 'created' };
    },
    complete: async (_id, url) => {
      receipt = { ...receipt, status: 'READY', url };
      await saveReceipt(receipt, false);
      return true;
    },
  }, transport, () => id);
  if (result.kind !== 'created') return { kind: result.kind, publicId: receipt?.publicId };
  try {
    const response = await checkUrl(result.item.url);
    return { kind: response.ok && response.contentType.startsWith('image/') ? 'verified' : 'delivery-unverified', publicId: result.item.publicId, url: result.item.url, httpStatus: response.status };
  } catch { return { kind: 'delivery-unverified', publicId: result.item.publicId, url: result.item.url }; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 3 || process.argv[2] !== '--upload-test') throw new Error('Pass --upload-test to authorize one test image upload.');
  const localEnv = dotenv.parse(await readFile(resolve('.env')));
  const config = mediaConfig(localEnv);
  const id = randomUUID();
  const receiptPath = resolve(`.env.cloudinary-test-${id}.json`);
  const result = await runConnectivityCheck({
    config, id, transport: cloudinaryTransport,
    saveReceipt: (receipt, first) => writeFile(receiptPath, JSON.stringify(receipt, null, 2), { flag: first ? 'wx' : 'w' }),
    checkUrl: async (url) => { const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) }); return { ok: response.ok, status: response.status, contentType: response.headers.get('content-type') ?? '' }; },
  });
  console.log(JSON.stringify({ ...result, ...(result.publicId ? { receiptPath } : {}) }));
  if (result.kind !== 'verified') process.exitCode = 1;
}
