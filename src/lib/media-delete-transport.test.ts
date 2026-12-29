import assert from 'node:assert/strict';
import test from 'node:test';
import { destroyManagedImage } from './media-delete-transport.ts';

test('Cloudinary destroy targets the server-owned identity and safely handles retry', async () => {
  const previous = globalThis.fetch;
  try {
    let result = 'ok';
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), 'https://api.cloudinary.com/v1_1/demo/image/destroy');
      assert.equal(init?.method, 'POST');
      const form = init?.body;
      assert.ok(form instanceof FormData); assert.equal(form.get('public_id'), 'pixel-store/prelaunch/id'); assert.equal(form.get('invalidate'), 'true');
      return Response.json({ result });
    };
    const config = { cloudName: 'demo', apiKey: 'key', apiSecret: 'secret' };
    assert.equal(await destroyManagedImage(config, 'pixel-store/prelaunch/id'), true);
    result = 'not found'; assert.equal(await destroyManagedImage(config, 'pixel-store/prelaunch/id'), true);
    result = 'unexpected'; assert.equal(await destroyManagedImage(config, 'pixel-store/prelaunch/id'), false);
  } finally { globalThis.fetch = previous; }
});
