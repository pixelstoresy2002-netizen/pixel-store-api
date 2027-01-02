import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { reserveMediaDeletion } from '../src/lib/data/admin-media-delete-core.ts';

test('independent processes reconcile interrupted upload with persistent fake provider', { timeout: 240000 }, async () => {
  const bin = resolve(process.env.LOCALAPPDATA, 'PixelStore/postgresql18/pgsql/bin');
  const root = resolve(process.env.LOCALAPPDATA, `PixelStore/v10-media-test-${randomUUID()}`), data = resolve(root, 'data'); await mkdir(root);
  const listener = createServer(); await new Promise((ok, fail) => { listener.once('error', fail); listener.listen(0, '127.0.0.1', ok); }); const port = listener.address().port; await new Promise((ok) => listener.close(ok));
  assert.equal(spawnSync(resolve(bin, 'initdb.exe'), ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-locale'], { timeout: 60000 }).status, 0);
  assert.equal(spawnSync(resolve(bin, 'pg_ctl.exe'), ['-D', data, '-l', resolve(root, 'postgres.log'), '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start'], { timeout: 60000 }).status, 0);
  const admin = new pg.Client({ connectionString: `postgresql://postgres@127.0.0.1:${port}/postgres` });
  const url = `postgresql://postgres@127.0.0.1:${port}/pixel_store_reconcile_test`, marker = randomBytes(16).toString('hex'), config = resolve('scripts', `.v10-media-${randomUUID()}.config.ts`); let db;
  try {
    await admin.connect(); await admin.query('CREATE DATABASE pixel_store_reconcile_test'); await admin.query(`ALTER DATABASE pixel_store_reconcile_test SET "pixel_store.test_instance" = '${marker}'`);
    await writeFile(config, `import { defineConfig } from 'prisma/config'; export default defineConfig({ schema: ${JSON.stringify(resolve('prisma/schema.prisma'))}, migrations: { path: ${JSON.stringify(resolve('prisma/migrations'))} }, datasource: { url: process.env.PIXEL_V10_MEDIA_URL! } });`);
    const migration = spawnSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--config', config], { env: { ...process.env, PIXEL_V10_MEDIA_URL: url }, encoding: 'utf8', timeout: 60000 }); assert.equal(migration.status, 0, migration.stderr);
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    const category = await db.category.create({ data: { slug: 'recovery-test', nameAr: 'اختبار', nameEn: 'Test' } }), brand = await db.brand.create({ data: { slug: 'recovery-test', name: 'Test', normalizedName: 'test' } });
    const run = (phase, id, seed, expectSuccess = true) => {
      const child = spawnSync(process.execPath, ['--experimental-strip-types', resolve('scripts/v10-media-recovery-worker.mjs'), phase, id, String(seed), category.id, brand.id], { env: { ...process.env, PIXEL_MEDIA_V10_TEST_URL: url, PIXEL_LOCAL_TEST_MARKER: marker, PIXEL_MEDIA_V10_TEST_ROOT: root, CLOUDINARY_CLOUD_NAME: 'demo' }, encoding: 'utf8', timeout: 60000 });
      if (phase === 'upload-crash') { assert.equal(child.status, 77); return null; }
      if (!expectSuccess) { assert.notEqual(child.status, 0); return null; }
      assert.equal(child.status, 0, child.stderr); return JSON.parse(child.stdout);
    };
    const reserved = randomUUID(); assert.equal(run('reserve', reserved, 1).kind, 'created');
    assert.equal(run('upload-interrupted', reserved, 1).kind, 'pending'); assert.equal((await readdir(resolve(root, 'provider'))).length, 0);
    const id = randomUUID(); run('upload-crash', id, 2); assert.equal((await db.managedMedia.findUniqueOrThrow({ where: { id } })).status, 'PENDING'); assert.equal((await readdir(resolve(root, 'provider'))).length, 1);
    assert.equal(run('upload-interrupted', id, 2).kind, 'pending'); assert.equal((await readdir(resolve(root, 'provider'))).length, 1);
    await db.managedMedia.update({ where: { id }, data: { updatedAt: new Date(Date.now() - 360000) } });
    assert.equal(run('absent', id, 2).kind, 'provider-absent-review');
    assert.equal(run('uncertain', id, 2).kind, 'provider-uncertain');
    assert.equal(run('foreign', id, 2).kind, 'provider-mismatch');
    assert.equal(run('stale', id, 2).kind, 'stale'); assert.equal((await db.managedMedia.findUniqueOrThrow({ where: { id } })).status, 'PENDING');
    await db.managedMedia.update({ where: { id }, data: { updatedAt: new Date(Date.now() - 360000) } });
    assert.equal(run('reconcile', id, 2).kind, 'promoted'); const ready = await db.managedMedia.findUniqueOrThrow({ where: { id } }); assert.equal(ready.status, 'READY');
    assert.equal(run('reconcile', id, 2).kind, 'not-pending');
    const first = run('attach', id, 2); assert.equal(first.kind, 'created'); const replay = run('attach', id, 2); assert.equal(replay.kind, 'unchanged'); assert.equal(replay.id, first.id);
    assert.equal(run('attach-shared', id, 2).kind, 'created'); assert.equal(await db.productImage.count({ where: { publicId: ready.publicId } }), 2);
    const deletion = await db.$transaction((tx) => reserveMediaDeletion(tx, { id, expectedUpdatedAt: ready.updatedAt.toISOString() }, 'demo'), { isolationLevel: 'Serializable' }); assert.equal(deletion.kind, 'referenced');
    const deletedPending = randomUUID(); assert.equal(run('upload-interrupted', deletedPending, 3).kind, 'pending');
    await db.managedMedia.update({ where: { id: deletedPending }, data: { status: 'DELETE_PENDING', updatedAt: new Date(Date.now() - 360000) } });
    assert.equal(run('reconcile', deletedPending, 3).kind, 'not-pending'); run('attach', deletedPending, 3, false);
    assert.equal((await readFile(resolve(root, 'provider', `${id}.png`))).length, 9); assert.equal((await readdir(resolve(root, 'provider'))).length, 2);
    assert.equal(await db.managedMedia.count(), 3); assert.equal(await db.product.count(), 2); assert.equal(await db.productImage.count(), 2);
  } finally { await db?.$disconnect(); await admin.end(); await unlink(config).catch(() => {}); spawnSync(resolve(bin, 'pg_ctl.exe'), ['-D', data, '-m', 'fast', '-w', 'stop'], { timeout: 60000 }); }
});
