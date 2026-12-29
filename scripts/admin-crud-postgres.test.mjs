import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { deleteAdminRecord } from '../src/lib/data/admin-delete-core.ts';
import { deleteAdminVariant } from '../src/lib/data/admin-variant-delete-core.ts';
import { reserveMediaDeletion } from '../src/lib/data/admin-media-delete-core.ts';

test('isolated PostgreSQL enforces deletion references, snapshots and media concurrency', { timeout: 180000 }, async () => {
  const bin = resolve(process.env.LOCALAPPDATA, 'PixelStore/postgresql18/pgsql/bin');
  const root = resolve(process.env.LOCALAPPDATA, `PixelStore/admin-crud-synthetic-${randomUUID()}`), data = resolve(root, 'data');
  await mkdir(root);
  const listener = createServer(); await new Promise((ok, fail) => { listener.once('error', fail); listener.listen(0, '127.0.0.1', ok); });
  const port = listener.address().port; await new Promise((ok) => listener.close(ok));
  assert.equal(spawnSync(resolve(bin, 'initdb.exe'), ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-locale'], { timeout: 60000 }).status, 0);
  assert.equal(spawnSync(resolve(bin, 'pg_ctl.exe'), ['-D', data, '-l', resolve(root, 'postgres.log'), '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start'], { timeout: 60000 }).status, 0);
  const url = `postgresql://postgres@127.0.0.1:${port}/postgres`, admin = new pg.Client({ connectionString: url });
  let prisma;
  try {
    await admin.connect();
    const dir = resolve('prisma/migrations'), migrations = (await readdir(dir, { withFileTypes: true })).filter((x) => x.isDirectory()).map((x) => x.name).sort();
    for (const name of migrations) await admin.query(await readFile(resolve(dir, name, 'migration.sql'), 'utf8'));
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    const serial = (fn) => prisma.$transaction(fn, { isolationLevel: 'Serializable' });
    const category = await prisma.category.create({ data: { slug: 'parent', nameAr: 'أ', nameEn: 'A' } });
    const child = await prisma.category.create({ data: { slug: 'child', nameAr: 'ب', nameEn: 'B', parentId: category.id } });
    const brand = await prisma.brand.create({ data: { slug: 'brand', name: 'Brand', normalizedName: 'brand' } });
    const product = await prisma.product.create({ data: { slug: 'product', sku: 'SKU-1', nameAr: 'منتج', descriptionAr: 'وصف', priceUsdCents: 10000, stockStatus: 'IN_STOCK', categoryId: category.id, brandId: brand.id, variantAxisName: 'Size' } });
    const variant = await prisma.productVariant.create({ data: { productId: product.id, value: 'Small', normalizedValue: 'small', priceUsdCents: 9000, stockStatus: 'IN_STOCK', isActive: false } });
    const offer = await prisma.offer.create({ data: { productId: product.id, titleAr: 'عرض', titleEn: 'Offer', priceUsdCents: 8000, startsAt: new Date('2020-01-01'), endsAt: new Date('2090-01-01'), isEnabled: true } });
    const inquiry = await prisma.customerRequest.create({ data: { customerName: 'Synthetic', customerPhone: '123456789', productId: product.id, productNameArSnapshot: 'منتج', productNameEnSnapshot: 'Product', productSkuSnapshot: 'SKU-1', variantIdSnapshot: variant.id, variantAxisNameSnapshot: 'Size', variantValueSnapshot: 'Small', usdPriceCentsSnapshot: 9000, usdRateSnapshot: 100, sypPriceSnapshot: 9000n } });
    const input = (x) => ({ id: x.id, expectedUpdatedAt: x.updatedAt.toISOString() });
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'category', input(category)))).kind, 'referenced');
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'brand', input(brand)))).kind, 'referenced');
    assert.equal((await prisma.$transaction((tx) => deleteAdminVariant(tx, { id: variant.id, productId: product.id, expectedUpdatedAt: product.updatedAt.toISOString() }), { isolationLevel: 'ReadCommitted' })).kind, 'historical');
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'offer', input(offer)))).kind, 'deleted');
    assert.equal(await prisma.offer.count({ where: { productId: product.id } }), 0);
    assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).priceUsdCents, 10000);
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'product', input(product)))).kind, 'deleted');
    assert.equal(await prisma.product.findUnique({ where: { id: product.id } }), null);
    const historical = await prisma.customerRequest.findUniqueOrThrow({ where: { id: inquiry.id } });
    assert.equal(historical.productId, null); assert.equal(historical.variantIdSnapshot, variant.id); assert.equal(historical.usdPriceCentsSnapshot, 9000); assert.equal(historical.sypPriceSnapshot, 9000n);
    assert.equal(await prisma.productVariant.count({ where: { productId: product.id } }), 0);
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'category', input(category)))).kind, 'referenced');
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'category', input(child)))).kind, 'deleted');
    assert.equal(await prisma.category.findUnique({ where: { id: child.id } }), null);
    const spareBrand = await prisma.brand.create({ data: { slug: 'spare-brand', name: 'Spare', normalizedName: 'spare' } });
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'brand', input(spareBrand)))).kind, 'deleted');
    assert.equal(await prisma.brand.findUnique({ where: { id: spareBrand.id } }), null);
    const tag = await prisma.useCaseTag.create({ data: { slug: 'tag', nameAr: 'س', nameEn: 'T', categories: { connect: { id: category.id } } } });
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'tag', input(tag)))).kind, 'deleted');
    assert.equal(await prisma.useCaseTag.findUnique({ where: { id: tag.id } }), null);
    assert.ok(await prisma.category.findUnique({ where: { id: category.id } }));
    const service = await prisma.storeService.create({ data: { slug: 'service', nameAr: 'خدمة', nameEn: 'Service', descriptionAr: 'وصف', descriptionEn: 'Description' } });
    const mediaId = randomUUID(), publicId = `pixel-store/prelaunch/${mediaId}`, mediaUrl = `https://res.cloudinary.com/demo/image/upload/v1/${publicId}.png`;
    const media = await prisma.managedMedia.create({ data: { id: mediaId, publicId, url: mediaUrl, mimeType: 'image/png', sizeBytes: 100, sha256: 'a'.repeat(64), status: 'READY' } });
    await prisma.serviceImage.create({ data: { serviceId: service.id, publicId, url: mediaUrl } });
    const banner = await prisma.homepageBanner.create({ data: { kind: 'HERO', titleAr: 'تجربة', titleEn: 'Test', imagePublicId: publicId, imageUrl: mediaUrl } });
    assert.equal((await serial((tx) => reserveMediaDeletion(tx, input(media), 'demo'))).kind, 'referenced');
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'service', input(service)))).kind, 'deleted');
    assert.equal(await prisma.storeService.findUnique({ where: { id: service.id } }), null);
    assert.equal(await prisma.serviceImage.count({ where: { serviceId: service.id } }), 0);
    assert.ok(await prisma.managedMedia.findUnique({ where: { id: mediaId } }));
    assert.equal((await serial((tx) => reserveMediaDeletion(tx, input(media), 'demo'))).kind, 'referenced');
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'banner', input(banner)))).kind, 'deleted');
    assert.equal(await prisma.homepageBanner.findUnique({ where: { id: banner.id } }), null);
    assert.ok(await prisma.managedMedia.findUnique({ where: { id: mediaId } }));
    assert.equal((await serial((tx) => reserveMediaDeletion(tx, input(media), 'demo'))).kind, 'reserved');
    assert.equal((await prisma.managedMedia.findUniqueOrThrow({ where: { id: mediaId } })).status, 'DELETE_PENDING');
    const concurrentService = await prisma.storeService.create({ data: { slug: 'concurrent-service', nameAr: 'خدمة', nameEn: 'Service', descriptionAr: 'وصف', descriptionEn: 'Description' } });
    const concurrentMediaId = randomUUID(), concurrentPublicId = `pixel-store/prelaunch/${concurrentMediaId}`, concurrentUrl = `https://res.cloudinary.com/demo/image/upload/v1/${concurrentPublicId}.png`;
    await prisma.managedMedia.create({ data: { id: concurrentMediaId, publicId: concurrentPublicId, url: concurrentUrl, mimeType: 'image/png', sizeBytes: 100, sha256: 'b'.repeat(64), status: 'READY' } });
    const a = new pg.Client({ connectionString: url }), b = new pg.Client({ connectionString: url });
    await Promise.all([a.connect(), b.connect()]);
    try {
      await a.query('BEGIN ISOLATION LEVEL SERIALIZABLE'); await b.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
      assert.equal((await a.query('SELECT status FROM "ManagedMedia" WHERE id=$1', [concurrentMediaId])).rows[0].status, 'READY');
      await b.query('SELECT count(*) FROM "ServiceImage" WHERE "publicId"=$1 OR url=$2', [concurrentPublicId, concurrentUrl]);
      await b.query('UPDATE "ManagedMedia" SET status=$1 WHERE id=$2', ['DELETE_PENDING', concurrentMediaId]);
      await a.query('INSERT INTO "ServiceImage" (id,"serviceId","publicId",url) VALUES ($1,$2,$3,$4)', [randomUUID(), concurrentService.id, concurrentPublicId, concurrentUrl]);
      let aCommitted = false, bCommitted = false;
      try { await a.query('COMMIT'); aCommitted = true; } catch { await a.query('ROLLBACK'); }
      try { await b.query('COMMIT'); bCommitted = true; } catch { await b.query('ROLLBACK'); }
      assert.equal(aCommitted && bCommitted, false, 'concurrent attach and delete reservation must not both commit');
      const current = await prisma.managedMedia.findUniqueOrThrow({ where: { id: concurrentMediaId } });
      const attached = await prisma.serviceImage.count({ where: { publicId: concurrentPublicId } });
      assert.equal(current.status === 'DELETE_PENDING' && attached > 0, false);
    } finally { await Promise.all([a.end(), b.end()]); }
    const product2 = await prisma.product.create({ data: { slug: 'product-2', sku: 'SKU-2', nameAr: 'منتج', descriptionAr: 'وصف', priceUsdCents: 100, stockStatus: 'IN_STOCK', categoryId: category.id, brandId: brand.id, variantAxisName: 'Size' } });
    const variant2 = await prisma.productVariant.create({ data: { productId: product2.id, value: 'Large', normalizedValue: 'large', priceUsdCents: 100, stockStatus: 'IN_STOCK', isActive: false } });
    const inquiryTx = new pg.Client({ connectionString: url }); await inquiryTx.connect();
    try {
      await inquiryTx.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      await inquiryTx.query('SELECT id FROM "ProductVariant" WHERE id=$1 FOR KEY SHARE', [variant2.id]);
      await inquiryTx.query('INSERT INTO "CustomerRequest" (id,"customerName","customerPhone","productId","productNameArSnapshot","productNameEnSnapshot","productSkuSnapshot","variantIdSnapshot","variantAxisNameSnapshot","variantValueSnapshot","usdPriceCentsSnapshot","usdRateSnapshot","sypPriceSnapshot","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now())', [randomUUID(), 'Synthetic', '123456789', product2.id, 'منتج', 'Product', 'SKU-2', variant2.id, 'Size', 'Large', 100, 100, 100]);
      let settled = false;
      const deletion = prisma.$transaction((tx) => deleteAdminVariant(tx, { id: variant2.id, productId: product2.id, expectedUpdatedAt: product2.updatedAt.toISOString() }), { isolationLevel: 'ReadCommitted' }).then((result) => { settled = true; return result; });
      await new Promise((ok) => setTimeout(ok, 250)); assert.equal(settled, false);
      await inquiryTx.query('COMMIT'); assert.equal((await deletion).kind, 'historical');
      assert.ok(await prisma.productVariant.findUnique({ where: { id: variant2.id } }));
    } finally { await inquiryTx.end(); }
    const eligible = await prisma.productVariant.create({ data: { productId: product2.id, value: 'Medium', normalizedValue: 'medium', priceUsdCents: 100, stockStatus: 'IN_STOCK', isActive: false } });
    assert.equal((await prisma.$transaction((tx) => deleteAdminVariant(tx, { id: eligible.id, productId: product2.id, expectedUpdatedAt: product2.updatedAt.toISOString() }), { isolationLevel: 'ReadCommitted' })).kind, 'deleted');
    assert.equal(await prisma.productVariant.findUnique({ where: { id: eligible.id } }), null);
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'customer-request', input(historical)))).kind, 'deleted');
    assert.equal(await prisma.customerRequest.count({ where: { id: inquiry.id } }), 0);
  } finally {
    if (prisma) await prisma.$disconnect();
    await admin.end().catch(() => {});
    assert.equal(spawnSync(resolve(bin, 'pg_ctl.exe'), ['-D', data, '-m', 'fast', '-w', 'stop'], { timeout: 30000 }).status, 0);
  }
});
