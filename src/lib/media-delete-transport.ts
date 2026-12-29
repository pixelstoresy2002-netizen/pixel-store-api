import type { MediaConfig } from './media-upload-core.ts';

/** Cloudinary destroy is idempotent for a missing asset; never expose credentials. */
export async function destroyManagedImage(config: MediaConfig, publicId: string) {
  const form = new FormData();
  form.set('public_id', publicId);
  form.set('invalidate', 'true');
  const authorization = Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64');
  const response = await fetch(`https://api.cloudinary.com/v1_1/${config.cloudName}/image/destroy`, {
    method: 'POST', headers: { Authorization: `Basic ${authorization}` }, body: form, signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) return false;
  const value: unknown = await response.json();
  return typeof value === 'object' && value !== null && 'result' in value && (value.result === 'ok' || value.result === 'not found');
}
