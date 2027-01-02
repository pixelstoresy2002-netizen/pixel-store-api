import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import pg from 'pg';

test('isolated PostgreSQL validates phone and trusted-source inquiry guards', { timeout: 240000 }, async () => {
  const bin = resolve(process.env.LOCALAPPDATA, 'PixelStore/postgresql18/pgsql/bin');
  const root = resolve(process.env.LOCALAPPDATA, `PixelStore/inquiry-v9-test-${randomUUID()}`), data = resolve(root, 'data'); await mkdir(root);
  const listener = createServer(); await new Promise((ok, fail) => { listener.once('error', fail); listener.listen(0, '127.0.0.1', ok); }); const port = listener.address().port; await new Promise((ok) => listener.close(ok));
  assert.equal(spawnSync(resolve(bin, 'initdb.exe'), ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-locale'], { timeout: 60000 }).status, 0);
  assert.equal(spawnSync(resolve(bin, 'pg_ctl.exe'), ['-D', data, '-l', resolve(root, 'postgres.log'), '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start'], { timeout: 60000 }).status, 0);
  const admin = new pg.Client({ connectionString: `postgresql://postgres@127.0.0.1:${port}/postgres` });
  const url = `postgresql://postgres@127.0.0.1:${port}/pixel_store_inquiry_test`, marker = randomBytes(16).toString('hex'), config = resolve('scripts', `.v9-inquiry-${randomUUID()}.config.ts`);
  try {
    await admin.connect(); await admin.query('CREATE DATABASE pixel_store_inquiry_test'); await admin.query(`ALTER DATABASE pixel_store_inquiry_test SET "pixel_store.test_instance" = '${marker}'`);
    await writeFile(config, `import { defineConfig } from 'prisma/config'; export default defineConfig({ schema: ${JSON.stringify(resolve('prisma/schema.prisma'))}, migrations: { path: ${JSON.stringify(resolve('prisma/migrations'))} }, datasource: { url: process.env.PIXEL_V9_INQUIRY_URL! } });`);
    const migration = spawnSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--config', config], { env: { ...process.env, PIXEL_V9_INQUIRY_URL: url }, encoding: 'utf8', timeout: 60000 }); assert.equal(migration.status, 0, migration.stderr);
    const result = spawnSync(process.execPath, ['--experimental-strip-types', '--test', resolve('scripts/inquiry-postgres.integration.test.mjs')], { env: { ...process.env, PIXEL_INQUIRY_TEST_DATABASE_URL: url, PIXEL_LOCAL_TEST_MARKER: marker }, encoding: 'utf8', timeout: 100000 });
    assert.equal(result.status, 0, `Isolated inquiry integration failed.\n${result.stdout}\n${result.stderr}`);
  } finally { await admin.end(); await unlink(config).catch(() => {}); spawnSync(resolve(bin, 'pg_ctl.exe'), ['-D', data, '-m', 'fast', '-w', 'stop'], { timeout: 60000 }); }
});
