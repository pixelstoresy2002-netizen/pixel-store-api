import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { loadApprovedPlan, updateServiceImageLinks } from './service-image-migration-core.mjs';

test('isolated PostgreSQL rolls back a failed update, preserves other media and resumes idempotently', { timeout: 120000 }, async () => {
  const bin = resolve(process.env.LOCALAPPDATA, 'PixelStore/postgresql18/pgsql/bin');
  const root = resolve(process.env.LOCALAPPDATA, `PixelStore/service-image-synthetic-${randomUUID()}`), data = resolve(root, 'data');
  await mkdir(root);
  const listener = createServer(); await new Promise((ok, fail) => { listener.once('error', fail); listener.listen(0, '127.0.0.1', ok); });
  const port = listener.address().port; await new Promise((ok) => listener.close(ok));
  const init = spawnSync(resolve(bin, 'initdb.exe'), ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-locale'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(init.status, 0, 'Synthetic initdb failed');
  const start = spawnSync(resolve(bin, 'pg_ctl.exe'), ['-D', data, '-l', resolve(root, 'postgres.log'), '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(start.status, 0, 'Synthetic PostgreSQL failed to start');
  const url = `postgresql://postgres@127.0.0.1:${port}/postgres`, admin = new pg.Client({ connectionString: url });
  let prisma;
  try {
    await admin.connect();
    await admin.query('CREATE TABLE "StoreService" (id uuid PRIMARY KEY, slug text UNIQUE NOT NULL); CREATE TABLE "ServiceImage" (id uuid PRIMARY KEY, "serviceId" uuid NOT NULL REFERENCES "StoreService"(id), "publicId" text UNIQUE NOT NULL, url text NOT NULL, "altAr" text, "altEn" text, "sortOrder" integer NOT NULL, UNIQUE("serviceId", "sortOrder")); CREATE TABLE "ManagedMedia" (id uuid PRIMARY KEY, "publicId" text UNIQUE NOT NULL, url text, "mimeType" text NOT NULL, "sizeBytes" integer NOT NULL, sha256 char(64) NOT NULL, status text NOT NULL); CREATE TABLE "UntouchedMedia" (id text PRIMARY KEY, url text NOT NULL);');
    await admin.query('INSERT INTO "UntouchedMedia" VALUES ($1,$2),($3,$4)', ['product', 'product-before', 'banner', 'banner-before']);
    const entries = await loadApprovedPlan('data/service-image-migration-manifest.json', '../pixel-store-design/public/assets/services');
    for (const row of entries) {
      await admin.query('INSERT INTO "StoreService" VALUES ($1,$2) ON CONFLICT DO NOTHING', [row.serviceId, row.slug]);
      await admin.query('INSERT INTO "ServiceImage" VALUES ($1,$2,$3,$4,$5,$6,$7)', [row.id, row.serviceId, row.publicId, row.url, row.altAr, row.altEn, row.sortOrder]);
      await admin.query('INSERT INTO "ManagedMedia" VALUES ($1,$2,$3,$4,$5,$6,$7)', [row.mediaId, row.proposedPublicId, `https://res.cloudinary.com/eg8a5nuc/image/upload/v1/${row.proposedPublicId}.png`, 'image/png', row.pngSizeBytes, row.pngSha256, 'READY']);
    }
    await admin.query(`CREATE FUNCTION fail_service_image() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${entries[8].id}'::uuid THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER failure BEFORE UPDATE ON "ServiceImage" FOR EACH ROW EXECUTE FUNCTION fail_service_image();`);
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    await assert.rejects(prisma.$transaction((tx) => updateServiceImageLinks(tx, entries), { isolationLevel: 'Serializable' }));
    assert.equal(Number((await admin.query('SELECT count(*) FROM "ServiceImage" WHERE "publicId" LIKE $1', ['local-demo:%'])).rows[0].count), 15);
    await admin.query('ALTER TABLE "ServiceImage" DISABLE TRIGGER failure');
    assert.deepEqual(await prisma.$transaction((tx) => updateServiceImageLinks(tx, entries), { isolationLevel: 'Serializable' }), { updated: 15 });
    assert.deepEqual(await prisma.$transaction((tx) => updateServiceImageLinks(tx, entries), { isolationLevel: 'Serializable' }), { updated: 0, alreadyApplied: true });
    const after = await admin.query('SELECT id, "serviceId", "altAr", "altEn", "sortOrder" FROM "ServiceImage"');
    for (const row of entries) { const got = after.rows.find((x) => x.id === row.id); assert.deepEqual(got, { id: row.id, serviceId: row.serviceId, altAr: row.altAr, altEn: row.altEn, sortOrder: row.sortOrder }); }
    assert.deepEqual((await admin.query('SELECT * FROM "UntouchedMedia" ORDER BY id')).rows, [{ id: 'banner', url: 'banner-before' }, { id: 'product', url: 'product-before' }]);
  } finally {
    if (prisma) await prisma.$disconnect();
    await admin.end().catch(() => {});
    const stop = spawnSync(resolve(bin, 'pg_ctl.exe'), ['-D', data, '-m', 'fast', '-w', 'stop'], { encoding: 'utf8', timeout: 30000 });
    assert.equal(stop.status, 0, 'Synthetic PostgreSQL did not stop');
  }
});
