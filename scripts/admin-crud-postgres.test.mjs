import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { deleteAdminRecord } from '../src/lib/data/admin-delete-core.ts';
import { deleteAdminVariant } from '../src/lib/data/admin-variant-delete-core.ts';
import { reserveMediaDeletion } from '../src/lib/data/admin-media-delete-core.ts';
import { createAdminProductCore } from '../src/lib/data/admin-product-mutation-core.ts';
import { adminProductCreateSchema } from '../src/lib/admin-product-contract.ts';

test('isolated PostgreSQL exercises create parity and deletion safety', { timeout: 180000 }, async (t) => {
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
    const simple = await prisma.product.create({ data: { slug: 'simple', sku: 'SKU-SIMPLE', nameAr: 'منتج', descriptionAr: 'وصف', priceUsdCents: 10000, stockStatus: 'IN_STOCK', categoryId: category.id, brandId: brand.id } });
    const variant = await prisma.productVariant.create({ data: { productId: product.id, value: 'Small', normalizedValue: 'small', priceUsdCents: 9000, stockStatus: 'IN_STOCK', isActive: false } });
    const offer = await prisma.offer.create({ data: { productId: simple.id, titleAr: 'عرض', titleEn: 'Offer', priceUsdCents: 8000, startsAt: new Date('2020-01-01'), endsAt: new Date('2090-01-01'), isEnabled: true } });
    const inquiry = await prisma.customerRequest.create({ data: { customerName: 'Synthetic', customerPhone: '123456789', productId: product.id, productNameArSnapshot: 'منتج', productNameEnSnapshot: 'Product', productSkuSnapshot: 'SKU-1', variantIdSnapshot: variant.id, variantAxisNameSnapshot: 'Size', variantValueSnapshot: 'Small', usdPriceCentsSnapshot: 9000, usdRateSnapshot: 100, sypPriceSnapshot: 9000n } });
    const input = (x) => ({ id: x.id, expectedUpdatedAt: x.updatedAt.toISOString() });
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'category', input(category)))).kind, 'referenced');
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'brand', input(brand)))).kind, 'referenced');
    assert.equal((await prisma.$transaction((tx) => deleteAdminVariant(tx, { id: variant.id, productId: product.id, expectedUpdatedAt: product.updatedAt.toISOString() }), { isolationLevel: 'ReadCommitted' })).kind, 'historical');
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'offer', input(offer)))).kind, 'deleted');
    assert.equal(await prisma.offer.count({ where: { productId: simple.id } }), 0);
    assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: simple.id } })).priceUsdCents, 10000);
    const remainingOffer = await prisma.offer.create({ data: { productId: simple.id, titleAr: 'عرض', titleEn: 'Offer', priceUsdCents: 8500, startsAt: new Date('2020-01-01'), endsAt: new Date('2090-01-01'), isEnabled: true } });
    assert.equal((await serial((tx) => deleteAdminRecord(tx, 'product', input(simple)))).kind, 'deleted');
    assert.equal(await prisma.offer.findUnique({ where: { id: remainingOffer.id } }), null);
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
    const secondMediaId = randomUUID(), secondPublicId = `pixel-store/prelaunch/${secondMediaId}`;
    await prisma.managedMedia.create({ data: { id: secondMediaId, publicId: secondPublicId, url: `https://res.cloudinary.com/demo/image/upload/v1/${secondPublicId}.png`, mimeType: 'image/png', sizeBytes: 100, sha256: 'f'.repeat(64), status: 'READY' } });
    const virtual = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
    registerHooks({ resolve(specifier, context, nextResolve) {
      if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
      if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__parityPrisma;'), shortCircuit: true };
      if (specifier === '@/lib/admin-auth') return { url: virtual('export const getAdminAccess = async () => ({ authorization: "APPROVED" });'), shortCircuit: true };
      if (specifier.startsWith('@/')) return { url: new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, shortCircuit: true };
      if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
      return nextResolve(specifier, context);
    } });
    globalThis.__parityPrisma = prisma;
    process.env.ADMIN_ALLOWED_ORIGINS = 'https://admin.example.test';
    process.env.CLOUDINARY_CLOUD_NAME = 'demo';
    const request = (path, method, body) => new Request(`https://api.example.test${path}`, { method, headers: { origin: 'https://admin.example.test', 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const taxonomy = await import('../src/app/api/admin/taxonomy/[kind]/route.ts');
    const taxonomyWrite = async (kind, method, body) => {
      const response = await taxonomy[method](request(`/api/admin/taxonomy/${kind}`, method, body), { params: Promise.resolve({ kind }) });
      assert.equal(response.status, method === 'POST' ? 201 : 200);
      return (await response.json()).data.item;
    };
    await t.test('category, brand and tag create-read-update and associations', async () => {
    const taxCategory = await taxonomyWrite('categories', 'POST', { slug: 'parity-category', nameAr: 'تصنيف', nameEn: 'Category', parentId: category.id, mediaId, sortOrder: 4, isActive: true });
    assert.equal(taxCategory.parentId, category.id); assert.equal(taxCategory.imagePublicId, publicId); assert.equal(taxCategory.sortOrder, 4);
    const taxCategoryUpdated = await taxonomyWrite('categories', 'PATCH', { id: taxCategory.id, expectedUpdatedAt: taxCategory.updatedAt, mediaId: null, parentId: null, sortOrder: 5 });
    assert.equal(taxCategoryUpdated.imagePublicId, null); assert.equal(taxCategoryUpdated.parentId, null); assert.equal(taxCategoryUpdated.sortOrder, 5);
    const taxBrand = await taxonomyWrite('brands', 'POST', { slug: 'parity-brand', name: 'Parity Brand', sortOrder: 3, isActive: true });
    const taxBrandUpdated = await taxonomyWrite('brands', 'PATCH', { id: taxBrand.id, expectedUpdatedAt: taxBrand.updatedAt, name: 'Parity Brand Updated', sortOrder: 4 });
    assert.equal(taxBrandUpdated.name, 'Parity Brand Updated'); assert.equal(taxBrandUpdated.sortOrder, 4);
    const taxTag = await taxonomyWrite('use-case-tags', 'POST', { slug: 'parity-tag-route', nameAr: 'وسم', nameEn: 'Tag', categoryIds: [taxCategory.id], sortOrder: 3, isActive: true });
    assert.deepEqual((await prisma.useCaseTag.findUniqueOrThrow({ where: { id: taxTag.id }, include: { categories: true } })).categories.map((c) => c.id), [taxCategory.id]);
    await taxonomyWrite('use-case-tags', 'PATCH', { id: taxTag.id, expectedUpdatedAt: taxTag.updatedAt, categoryIds: [], nameEn: 'Updated Tag' });
    assert.equal((await prisma.useCaseTag.findUniqueOrThrow({ where: { id: taxTag.id }, include: { categories: true } })).categories.length, 0);
    });
    const banners = await import('../src/app/api/admin/banners/route.ts');
    await t.test('HERO and PROMO banner create and update', async () => {
    for (const kind of ['HERO', 'PROMO']) {
      const response = await banners.POST(request('/api/admin/banners', 'POST', { kind, titleAr: 'عنوان', titleEn: 'Title', subtitleAr: 'نص', subtitleEn: 'Text', destinationUrl: '/catalog', destinationLabelAr: 'اذهب', destinationLabelEn: 'Go', mediaId, isActive: false, sortOrder: 3 }));
      assert.equal(response.status, 201); const item = (await response.json()).data.item;
      assert.equal(item.kind, kind); assert.equal(item.imagePublicId, publicId); assert.equal(item.subtitleEn, 'Text'); assert.equal(item.destinationUrl, '/catalog');
      const updated = await banners.PATCH(request('/api/admin/banners', 'PATCH', { id: item.id, expectedUpdatedAt: item.updatedAt, subtitleEn: null, sortOrder: 4 }));
      assert.equal(updated.status, 200); const after = (await updated.json()).data.item; assert.equal(after.subtitleEn, null); assert.equal(after.imagePublicId, publicId);
      await prisma.homepageBanner.delete({ where: { id: item.id } });
    }
    });
    const services = await import('../src/app/api/admin/services/route.ts');
    await t.test('service create with gallery, update preservation and stale version', async () => {
    const serviceResponse = await services.POST(request('/api/admin/services', 'POST', { slug: 'complete-service', nameAr: 'خدمة', nameEn: 'Service', descriptionAr: 'وصف', descriptionEn: 'Description', shortDescriptionAr: 'قصير', shortDescriptionEn: 'Short', isFeatured: true, isActive: false, sortOrder: 2, highlights: [{ titleAr: 'ميزة', titleEn: 'Benefit', descriptionAr: '', descriptionEn: '' }], workflowSteps: [{ titleAr: 'خطوة', titleEn: 'Step', descriptionAr: 'وصف', descriptionEn: 'Description' }], galleryConfiguration: { items: [{ mediaId, altAr: 'صورة', altEn: 'Image' }, { mediaId: secondMediaId, altAr: 'الثانية', altEn: 'Second' }] } }));
    assert.equal(serviceResponse.status, 201);
    const serviceCreated = (await serviceResponse.json()).data.item;
    assert.equal(serviceCreated.isActive, false); assert.equal(serviceCreated.images.length, 2); assert.equal(serviceCreated.images[0].altAr, 'صورة'); assert.deepEqual(serviceCreated.images.map((image) => image.sortOrder), [0, 1]); assert.equal(serviceCreated.images[1].altEn, 'Second');
    assert.equal(serviceCreated.shortDescriptionEn, 'Short'); assert.equal(serviceCreated.highlights[0].titleEn, 'Benefit'); assert.equal(serviceCreated.workflowSteps[0].titleEn, 'Step');
    const serviceUpdate = await services.PATCH(request('/api/admin/services', 'PATCH', { id: serviceCreated.id, expectedUpdatedAt: serviceCreated.updatedAt, shortDescriptionEn: null }));
    assert.equal(serviceUpdate.status, 200); const updatedService = (await serviceUpdate.json()).data.item; assert.equal(updatedService.images[0].id, serviceCreated.images[0].id); assert.equal(updatedService.shortDescriptionEn, null);
    assert.equal((await services.PATCH(request('/api/admin/services', 'PATCH', { id: serviceCreated.id, expectedUpdatedAt: '2020-01-01T00:00:00.000Z', nameAr: 'قديم' }))).status, 409);
    await prisma.storeService.delete({ where: { id: serviceCreated.id } });
    });
    await t.test('complete products, variant images, offer and Customer visibility', async () => {
    const runner = { transaction: (fn) => serial(fn) };
    const createTag = await prisma.useCaseTag.create({ data: { slug: 'parity-tag', nameAr: 'وسم', nameEn: 'Tag' } });
    const initialProduct = { nameAr: 'منتج اختباري', nameEn: 'Synthetic product', descriptionAr: 'وصف', descriptionEn: 'Description', priceUsdCents: 10000, categoryId: category.id, brandId: brand.id, isActive: false, condition: 'USED', stockStatus: 'ON_REQUEST', isFeatured: true, isBestSeller: true, isNewArrival: true, sortOrder: 9, useCaseTagIds: [createTag.id], laptopSpecs: { processor: 'Synthetic CPU', memory: '16GB', storage: '1TB', display: '15in' }, galleryConfiguration: { items: [{ mediaId, altAr: 'صورة', altEn: 'Image' }, { mediaId: secondMediaId, altAr: 'الثانية', altEn: 'Second' }] }, attributeConfiguration: { items: [{ nameAr: 'لون', valueAr: 'أزرق', sortOrder: 0 }] } };
    const createdSimple = await createAdminProductCore(adminProductCreateSchema.parse(initialProduct), runner);
    assert.equal(createdSimple.kind, 'created');
    const simpleRecord = await prisma.product.findUniqueOrThrow({ where: { id: createdSimple.item.id }, include: { images: { orderBy: { sortOrder: 'asc' } }, attributes: true, useCaseTags: true, laptopSpecs: true } });
    assert.equal(simpleRecord.isActive, false); assert.equal(simpleRecord.condition, 'USED'); assert.equal(simpleRecord.images.length, 2); assert.equal(simpleRecord.images.find((image) => image.sortOrder === 0).publicId, publicId); assert.equal(simpleRecord.images.find((image) => image.sortOrder === 1).publicId, secondPublicId); assert.equal(simpleRecord.attributes.length, 1);
    assert.equal(simpleRecord.nameEn, 'Synthetic product'); assert.equal(simpleRecord.descriptionEn, 'Description'); assert.equal(simpleRecord.stockStatus, 'ON_REQUEST'); assert.equal(simpleRecord.priceUsdCents, 10000); assert.equal(simpleRecord.isFeatured, true); assert.equal(simpleRecord.isBestSeller, true); assert.equal(simpleRecord.isNewArrival, true); assert.equal(simpleRecord.sortOrder, 9); assert.equal(simpleRecord.images[0].altEn, 'Image');
    assert.equal(simpleRecord.useCaseTags[0].id, createTag.id); assert.equal(simpleRecord.laptopSpecs.processor, 'Synthetic CPU');
    const variantMediaId = randomUUID(), variantPublicId = `pixel-store/prelaunch/${variantMediaId}`;
    await prisma.managedMedia.create({ data: { id: variantMediaId, publicId: variantPublicId, url: `https://res.cloudinary.com/demo/image/upload/v1/${variantPublicId}.png`, mimeType: 'image/png', sizeBytes: 100, sha256: 'c'.repeat(64), status: 'READY' } });
    const createdVariant = await createAdminProductCore(adminProductCreateSchema.parse({ ...initialProduct, galleryConfiguration: { items: [{ mediaId: variantMediaId }] }, variantConfiguration: { enabled: true, axisName: 'Size', variants: [{ value: 'Small', priceUsdCents: 9000, stockStatus: 'ON_REQUEST', sortOrder: 0, isActive: true, imageMediaId: variantMediaId }] } }), runner);
    assert.equal(createdVariant.kind, 'created');
    const variantRecord = await prisma.product.findUniqueOrThrow({ where: { id: createdVariant.item.id }, include: { images: true, variants: true, attributes: true } });
    assert.equal(variantRecord.isActive, false); assert.equal(variantRecord.images.length, 1); assert.equal(variantRecord.attributes.length, 1); assert.equal(variantRecord.variants[0].imageId, variantRecord.images[0].id);
    const catalog = await import('../src/app/api/catalog/route.ts');
    const catalogResponse = await catalog.GET(new Request('https://api.example.test/api/catalog?limit=50'));
    assert.equal(catalogResponse.status, 200); const catalogItems = (await catalogResponse.json()).data.items;
    assert.equal(catalogItems.some((item) => item.id === createdSimple.item.id || item.id === createdVariant.item.id), false);
    const details = await import('../src/app/api/products/[slug]/route.ts');
    for (const created of [createdSimple, createdVariant]) {
      const response = await details.GET(new Request(`https://api.example.test/api/products/${created.item.slug}`), { params: Promise.resolve({ slug: created.item.slug }) });
      assert.equal(response.status, 404);
    }
    const offers = await import('../src/app/api/admin/offers/route.ts');
    const offerResponse = await offers.POST(request('/api/admin/offers', 'POST', { productId: createdSimple.item.id, titleAr: 'عرض', titleEn: 'Offer', descriptionAr: 'وصف', descriptionEn: 'Description', priceUsdCents: 9000, startsAt: '2027-01-01T00:00:00.000Z', endsAt: '2027-02-01T00:00:00.000Z', isEnabled: false, isExclusive: true, sortOrder: 7 }));
    assert.equal(offerResponse.status, 201); const offerCreated = (await offerResponse.json()).data.item;
    assert.equal(offerCreated.productId, createdSimple.item.id); assert.equal(offerCreated.isExclusive, true); assert.equal(offerCreated.sortOrder, 7);
    const offerUpdated = await offers.PATCH(request('/api/admin/offers', 'PATCH', { id: offerCreated.id, expectedUpdatedAt: offerCreated.updatedAt, descriptionEn: null, sortOrder: 8 }));
    assert.equal(offerUpdated.status, 200); assert.equal((await offerUpdated.json()).data.item.descriptionEn, null);
    const products = await import('../src/app/api/admin/products/route.ts');
    const productUpdated = await products.PATCH(request('/api/admin/products', 'PATCH', { id: createdSimple.item.id, expectedUpdatedAt: createdSimple.item.updatedAt, isFeatured: false }));
    assert.equal(productUpdated.status, 200); const productAfter = (await productUpdated.json()).data.item;
    assert.equal(productAfter.images[0].id, simpleRecord.images[0].id); assert.equal(productAfter.attributes[0].id, simpleRecord.attributes[0].id);
    assert.equal((await products.PATCH(request('/api/admin/products', 'PATCH', { id: createdSimple.item.id, expectedUpdatedAt: '2020-01-01T00:00:00.000Z', nameAr: 'قديم' }))).status, 409);
    const beforeRollback = await prisma.product.count();
    const failingRunner = { transaction: (fn) => serial((tx) => fn(new Proxy(tx, { get(target, key) { if (key === 'productImage') return { ...target.productImage, create: async () => { throw new Error('injected image failure'); } }; return target[key]; } }))) };
    await assert.rejects(createAdminProductCore(adminProductCreateSchema.parse(initialProduct), failingRunner), /injected image failure/);
    assert.equal(await prisma.product.count(), beforeRollback);
    const foreignMediaId = randomUUID();
    await prisma.managedMedia.create({ data: { id: foreignMediaId, publicId: `foreign/${foreignMediaId}`, url: `https://res.cloudinary.com/demo/image/upload/v1/foreign/${foreignMediaId}.png`, mimeType: 'image/png', sizeBytes: 100, sha256: '0'.repeat(64), status: 'READY' } });
    assert.equal((await createAdminProductCore(adminProductCreateSchema.parse({ ...initialProduct, galleryConfiguration: { items: [{ mediaId: foreignMediaId }] } }), runner)).kind, 'invalid-gallery');
    assert.equal((await services.POST(request('/api/admin/services', 'POST', { slug: 'foreign-media', nameAr: 'خدمة', nameEn: 'Service', descriptionAr: 'وصف', descriptionEn: 'Description', galleryConfiguration: { items: [{ mediaId: foreignMediaId }] } }))).status, 400);
    assert.equal((await banners.POST(request('/api/admin/banners', 'POST', { kind: 'HERO', titleAr: 'عنوان', titleEn: 'Title', mediaId: foreignMediaId }))).status, 400);
    assert.equal((await taxonomy.POST(request('/api/admin/taxonomy/categories', 'POST', { slug: 'foreign-category', nameAr: 'فئة', nameEn: 'Category', mediaId: foreignMediaId }), { params: Promise.resolve({ kind: 'categories' }) })).status, 400);
    const definitionsBefore = await prisma.attributeDefinition.count();
    const orphanCountBefore = await prisma.productAttribute.count();
    assert.equal((await createAdminProductCore(adminProductCreateSchema.parse({ ...initialProduct, attributeConfiguration: { items: [{ definitionId: simpleRecord.attributes[0].attributeDefinitionId, valueId: randomUUID(), sortOrder: 0 }] } }), runner)).kind, 'invalid-attribute');
    assert.equal(await prisma.attributeDefinition.count(), definitionsBefore); assert.equal(await prisma.productAttribute.count(), orphanCountBefore); assert.equal(await prisma.product.count(), beforeRollback);
    assert.equal((await createAdminProductCore(adminProductCreateSchema.parse({ ...initialProduct, galleryConfiguration: { items: [{ mediaId: randomUUID() }] } }), runner)).kind, 'invalid-gallery');
    assert.equal(await prisma.product.count(), beforeRollback);
    for (const status of ['PENDING', 'DELETE_PENDING']) {
      const badId = randomUUID(), badPublicId = `pixel-store/prelaunch/${badId}`;
      await prisma.managedMedia.create({ data: { id: badId, publicId: badPublicId, url: `https://res.cloudinary.com/demo/image/upload/v1/${badPublicId}.png`, mimeType: 'image/png', sizeBytes: 100, sha256: 'd'.repeat(64), status } });
      assert.equal((await createAdminProductCore(adminProductCreateSchema.parse({ ...initialProduct, galleryConfiguration: { items: [{ mediaId: badId }] } }), runner)).kind, 'invalid-gallery');
      const rejectedService = await services.POST(request('/api/admin/services', 'POST', { slug: `reject-${status.toLowerCase().replace('_', '-')}`, nameAr: 'خدمة', nameEn: 'Service', descriptionAr: 'وصف', descriptionEn: 'Description', galleryConfiguration: { items: [{ mediaId: badId }] } }));
      assert.equal(rejectedService.status, 400); assert.equal(await prisma.serviceImage.count({ where: { publicId: badPublicId } }), 0);
    }
    assert.equal(await prisma.product.count(), beforeRollback);
    assert.equal((await createAdminProductCore(adminProductCreateSchema.parse({ ...initialProduct, variantConfiguration: { enabled: true, axisName: 'Size', variants: [{ value: 'M', priceUsdCents: 1, stockStatus: 'IN_STOCK', sortOrder: 0, isActive: true, imageMediaId: randomUUID() }] } }), runner)).kind, 'invalid-image');
    const stagedMediaId = randomUUID(), stagedPublicId = `pixel-store/prelaunch/${stagedMediaId}`;
    await prisma.managedMedia.create({ data: { id: stagedMediaId, publicId: stagedPublicId, url: `https://res.cloudinary.com/demo/image/upload/v1/${stagedPublicId}.png`, mimeType: 'image/png', sizeBytes: 100, sha256: 'e'.repeat(64), status: 'READY' } });
    let resumeWrite; let signalWrite;
    const writing = new Promise((resolve) => { signalWrite = resolve; });
    const resume = new Promise((resolve) => { resumeWrite = resolve; });
    const pausedRunner = { transaction: (fn) => serial((tx) => fn(new Proxy(tx, { get(target, key) { if (key === 'productImage') return { ...target.productImage, create: async (args) => { signalWrite(); await resume; return target.productImage.create(args); } }; return target[key]; } }))) };
    const staged = createAdminProductCore(adminProductCreateSchema.parse({ ...initialProduct, slug: 'atomic-public-test', isActive: true, galleryConfiguration: { items: [{ mediaId: stagedMediaId }] } }), pausedRunner);
    await writing;
    try { assert.equal((await details.GET(new Request('https://api.example.test/api/products/atomic-public-test'), { params: Promise.resolve({ slug: 'atomic-public-test' }) })).status, 404); }
    finally { resumeWrite(); }
    const stagedResult = await staged; assert.equal(stagedResult.kind, 'created');
    assert.equal((await details.GET(new Request('https://api.example.test/api/products/atomic-public-test'), { params: Promise.resolve({ slug: 'atomic-public-test' }) })).status, 200);
    await prisma.product.delete({ where: { id: stagedResult.item.id } });
    await prisma.product.deleteMany({ where: { id: { in: [createdSimple.item.id, createdVariant.item.id] } } });
    });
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
