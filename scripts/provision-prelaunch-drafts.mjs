import { createHash } from 'node:crypto';
import { readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, resolve, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { adminProductCreateSchema, adminProductUpdateSchema } from '../src/lib/admin-product-contract.ts';
import { adminOfferCreateSchema, offerState } from '../src/lib/admin-offer-contract.ts';
import { taxonomyCreateWithKindSchema } from '../src/lib/admin-taxonomy-contract.ts';
import { createAdminProductCore, updateAdminProductMetadataCore } from '../src/lib/data/admin-product-mutation-core.ts';
import { saveOffer } from '../src/lib/data/admin-offer-core.ts';
import { normalizeAttributeIdentity } from '../src/lib/product-attributes.ts';
import { normalizeVariantValue, resolveVariantRepresentativePricing } from '../src/lib/product-variants.ts';
import { validatePrelaunchPlan } from './validate-prelaunch-plan.mjs';

const project = 'billowing-salad-56258743', branch = 'br-fancy-glitter-bbmo607e', endpoint = 'ep-ancient-wave-bbbzve00', database = 'neondb';
const target = `${project}/${branch}/${database}`;
const migrationNames = ['20261114000000_init_pixel_store', '20261122000000_remove_legacy_account_issuer', '20261214000000_add_product_variants', '20261214010000_add_product_attributes', '20261214020000_simplify_product_entry', '20261214030000_add_customer_request_variant_snapshots', '20261224000000_add_managed_media', '20261224010000_add_inquiry_attempt_guard'];
const hash = (value) => createHash('sha256').update(value).digest('hex');
function stableId(value) {
  const bytes = Buffer.from(hash(`pixel-store-prelaunch-v1:${value}`).slice(0, 32), 'hex');
  bytes[6] = (bytes[6] & 15) | 0x40; bytes[8] = (bytes[8] & 63) | 0x80;
  const h = bytes.toString('hex'); return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
export function compileDraftPlan(manifest, scope = 'draft-products-only') {
  validatePrelaunchPlan(manifest);
  if (!['draft-products-only', 'draft-products-and-offers'].includes(scope)) throw new Error('Unsupported provisioning scope.');
  if (scope === 'draft-products-and-offers' && (!manifest.offers.length || manifest.offers.some((offer) => offer.action !== 'create-if-absent'))) throw new Error('Offer plan is incomplete.');
  if (manifest.target.projectId !== project || manifest.target.branchId !== branch || manifest.target.database !== database) throw new Error('Unexpected manifest target.');
  const categories = new Map(manifest.categories.map((item) => [item.slug, item]));
  const brands = new Map(manifest.brands.map((item) => [item.slug, item]));
  const items = manifest.products.map((item) => {
    const category = categories.get(item.categorySlug), rawBrand = brands.get(item.brandSlug);
    if (!category || !rawBrand || (rawBrand.action === 'reuse' && !rawBrand.observedId) || (rawBrand.action === 'create-if-absent' && (!rawBrand.name || rawBrand.observedId))) throw new Error('Incomplete referenced taxonomy.');
    const brand = rawBrand.action === 'create-if-absent' ? { ...rawBrand, name: taxonomyCreateWithKindSchema.parse({ kind: 'brands', slug: rawBrand.slug, name: rawBrand.name }).name } : rawBrand;
    const productId = stableId(`product:${item.slug}`), brandId = brand.action === 'reuse' ? brand.observedId : stableId(`brand:${brand.slug}`);
    const variants = item.variants?.map((entry, sortOrder) => ({ ...entry, sortOrder, isActive: true }));
    const input = adminProductCreateSchema.parse({ slug: item.slug, nameAr: item.nameAr, priceUsdCents: item.temporaryBasePriceUsdCents ?? item.temporaryPriceUsdCents, categoryId: category.observedId, brandId, sku: `PXL-PRE-${hash(item.slug).slice(0, 16).toUpperCase()}`, ...(variants ? { variantConfiguration: { enabled: true, axisName: item.axisName, variants } } : {}) });
    if (item.attribute) adminProductUpdateSchema.parse({ id: productId, expectedUpdatedAt: '2026-01-01T00:00:00.000Z', attributeConfiguration: { createMissing: true, items: [{ nameAr: item.attribute.nameAr, valueAr: item.attribute.valueAr, sortOrder: 0 }] } });
    return { source: item, productId, category, brand, brandId, input, stockStatus: variants ? resolveVariantRepresentativePricing(variants).stockStatus : item.temporaryAvailability, variantIds: variants?.map((entry) => stableId(`variant:${item.slug}:${normalizeVariantValue(entry.value)}`)) ?? [] };
  });
  const readyOffers = manifest.offers.filter((offer) => offer.action === 'create-if-absent').map((offer) => ({ source: offer, id: stableId(`offer:${offer.key}`), input: adminOfferCreateSchema.parse({ productId: stableId(`product:${offer.productSlug}`), titleAr: offer.titleAr, titleEn: offer.titleEn, priceUsdCents: offer.temporaryPriceUsdCents, startsAt: offer.startsAt, endsAt: offer.endsAt, isEnabled: true }) }));
  return { items, offers: scope === 'draft-products-and-offers' ? readyOffers : [], omitted: { plannedOffers: manifest.offers.length - (scope === 'draft-products-and-offers' ? readyOffers.length : 0), media: manifest.media.length, banners: manifest.banners.length, services: manifest.services.length, customerRequests: manifest.customerRequests.length, unsupportedScopes: ['media', 'banners', 'services', 'settings', 'tags', 'publication', 'existing-record-updates'] }, scope };
}

function sameOwnedProduct(existing, planned) {
  const variants = [...existing.variants].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const expected = planned.input.variantConfiguration?.variants ?? [];
  if (existing.id !== planned.productId || existing.sku !== planned.input.sku || existing.nameAr !== planned.input.nameAr || existing.categoryId !== planned.input.categoryId || existing.brandId !== planned.brandId || existing.priceUsdCents !== planned.input.priceUsdCents || existing.isActive || existing.stockStatus !== planned.stockStatus || existing.variantAxisName !== (planned.input.variantConfiguration?.axisName ?? null) || variants.length !== expected.length) return false;
  if (variants.some((item, index) => item.id !== planned.variantIds[index] || item.value !== expected[index].value || item.priceUsdCents !== expected[index].priceUsdCents || item.stockStatus !== expected[index].stockStatus || !item.isActive || item.imageId !== null)) return false;
  if (!planned.source.attribute) return existing.attributes.length === 0;
  return existing.attributes.length === 1 && existing.attributes[0].sortOrder === 0 && existing.attributes[0].attributeDefinition.id === existing.attributes[0].attributeValue.attributeDefinitionId && existing.attributes[0].attributeDefinition.normalizedName === normalizeAttributeIdentity(planned.source.attribute.nameAr) && existing.attributes[0].attributeValue.normalizedValue === normalizeAttributeIdentity(planned.source.attribute.valueAr);
}
function transactionAdapter(tx, planned) {
  const product = {
    findUnique: (...args) => tx.product.findUnique(...args), updateMany: (...args) => tx.product.updateMany(...args), update: (...args) => tx.product.update(...args),
    create: (args) => tx.product.create({ ...args, data: { ...args.data, id: planned.productId, isActive: false, stockStatus: planned.stockStatus, ...(args.data.variants ? { variants: { create: args.data.variants.create.map((entry, index) => ({ ...entry, id: planned.variantIds[index] })) } } : {}) } }),
  };
  const attributeDefinition = { findUnique: (...args) => tx.attributeDefinition.findUnique(...args), create: (args) => tx.attributeDefinition.create({ ...args, data: { ...args.data, id: stableId(`definition:${args.data.normalizedName}`) } }) };
  const attributeValue = { findUnique: (...args) => tx.attributeValue.findUnique(...args), create: (args) => tx.attributeValue.create({ ...args, data: { ...args.data, id: stableId(`value:${args.data.attributeDefinitionId}:${args.data.normalizedValue}`) } }) };
  const productAttribute = { findMany: (...args) => tx.productAttribute.findMany(...args), deleteMany: (...args) => tx.productAttribute.deleteMany(...args), update: (...args) => tx.productAttribute.update(...args), create: (args) => tx.productAttribute.create({ ...args, data: { ...args.data, id: stableId(`association:${planned.productId}:${args.data.attributeDefinitionId}`) } }) };
  return { category: tx.category, brand: tx.brand, offer: tx.offer, productVariant: tx.productVariant, productImage: tx.productImage, managedMedia: tx.managedMedia, useCaseTag: tx.useCaseTag, laptopSpecs: tx.laptopSpecs, attributeDefinition, attributeValue, productAttribute, product };
}

/** Execute only within the caller's transaction. Plan mode performs reads only. */
export async function executeDraftPlan(tx, plan, mode) {
  if (!['dry-run', 'apply'].includes(mode)) throw new Error('Invalid mode.');
  const operations = [], createdBrands = new Map(), seenCategories = new Set(), seenBrands = new Set(), knownDefinitions = new Map(), knownValues = new Map();
  for (const planned of plan.items) {
    const category = await tx.category.findUnique({ where: { slug: planned.category.slug }, select: { id: true, isActive: true } });
    if (!category?.isActive || category.id !== planned.category.observedId) throw new Error('Category identity or visibility changed.');
    if (!seenCategories.has(planned.category.slug)) { seenCategories.add(planned.category.slug); operations.push({ kind: 'category', slug: planned.category.slug, id: category.id, action: 'reuse-existing' }); }
    let brand = createdBrands.get(planned.brand.slug) ?? await tx.brand.findUnique({ where: { slug: planned.brand.slug }, select: { id: true, name: true, isActive: true } });
    if (planned.brand.action === 'reuse') {
      if (!brand?.isActive || brand.id !== planned.brandId) throw new Error('Existing brand identity or visibility changed.');
      if (!seenBrands.has(planned.brand.slug)) { seenBrands.add(planned.brand.slug); operations.push({ kind: 'brand', slug: planned.brand.slug, id: brand.id, action: 'reuse-existing' }); }
    } else {
      if (brand && (brand.id !== planned.brandId || brand.name !== planned.brand.name || !brand.isActive)) throw new Error('Brand slug conflicts with an unrelated record.');
      if (!brand) {
        const byId = await tx.brand.findUnique({ where: { id: planned.brandId }, select: { id: true } });
        const byName = await tx.brand.findUnique({ where: { normalizedName: normalizeAttributeIdentity(planned.brand.name) }, select: { id: true } });
        if (byId || byName) throw new Error('Brand identity or normalized name conflicts with another record.');
        operations.push({ kind: 'brand', slug: planned.brand.slug, id: planned.brandId, name: planned.brand.name, isActive: true, action: mode === 'apply' ? 'created' : 'would-create' });
        brand = mode === 'apply' ? await tx.brand.create({ data: { id: planned.brandId, slug: planned.brand.slug, name: planned.brand.name, normalizedName: normalizeAttributeIdentity(planned.brand.name), isActive: true }, select: { id: true, name: true, isActive: true } }) : { id: planned.brandId, name: planned.brand.name, isActive: true };
      }
      createdBrands.set(planned.brand.slug, brand);
      if (!seenBrands.has(planned.brand.slug) && !operations.some((entry) => entry.kind === 'brand' && entry.slug === planned.brand.slug)) operations.push({ kind: 'brand', slug: planned.brand.slug, id: brand.id, action: 'skip-deterministic-id-matching-fields' });
      seenBrands.add(planned.brand.slug);
    }
    const existing = await tx.product.findUnique({ where: { slug: planned.source.slug }, include: { variants: true, attributes: { include: { attributeDefinition: true, attributeValue: true } } } });
    if (existing) {
      if (!sameOwnedProduct(existing, planned)) throw new Error('Product slug belongs to a different or modified record.');
      operations.push({ kind: 'product', slug: planned.source.slug, id: planned.productId, action: 'skip-owned-matching-scope' });
      continue;
    }
    const byId = await tx.product.findUnique({ where: { id: planned.productId }, select: { id: true } });
    const bySku = await tx.product.findUnique({ where: { sku: planned.input.sku }, select: { id: true } });
    if (byId || bySku) throw new Error('Product identity or SKU conflicts with another record.');
    if (planned.variantIds.length && (await tx.productVariant.findMany({ where: { id: { in: planned.variantIds } }, select: { id: true } })).length) throw new Error('Variant identity conflicts with another record.');
    operations.push({ kind: 'product', slug: planned.source.slug, id: planned.productId, sku: planned.input.sku, nameAr: planned.input.nameAr, categoryId: planned.input.categoryId, brandId: planned.brandId, priceUsdCents: planned.input.priceUsdCents, stockStatus: planned.stockStatus, isActive: false, axisName: planned.input.variantConfiguration?.axisName ?? null, variants: (planned.input.variantConfiguration?.variants ?? []).map((variant, index) => ({ id: planned.variantIds[index], ...variant })), action: mode === 'apply' ? 'created-hidden' : 'would-create-hidden', provenance: planned.source.provenance });
    if (planned.source.attribute) {
      const normalizedName = normalizeAttributeIdentity(planned.source.attribute.nameAr), normalizedValue = normalizeAttributeIdentity(planned.source.attribute.valueAr);
      let definition = knownDefinitions.get(normalizedName) ?? await tx.attributeDefinition.findUnique({ where: { normalizedName } });
      const createDefinition = !definition;
      if (!definition) {
        definition = { id: stableId(`definition:${normalizedName}`) };
        if (await tx.attributeDefinition.findUnique({ where: { id: definition.id }, select: { id: true } })) throw new Error('Attribute definition identity conflicts with another record.');
      }
      knownDefinitions.set(normalizedName, definition);
      const valueKey = `${definition.id}:${normalizedValue}`;
      let value = knownValues.get(valueKey) ?? (createDefinition ? null : await tx.attributeValue.findUnique({ where: { attributeDefinitionId_normalizedValue: { attributeDefinitionId: definition.id, normalizedValue } } }));
      const createValue = !value;
      if (!value) {
        value = { id: stableId(`value:${valueKey}`) };
        if (await tx.attributeValue.findUnique({ where: { id: value.id }, select: { id: true } })) throw new Error('Attribute value identity conflicts with another record.');
      }
      knownValues.set(valueKey, value);
      operations.push({ kind: 'attribute-definition', normalizedName, id: definition.id, action: createDefinition ? (mode === 'apply' ? 'created-with-product' : 'would-create') : 'reuse-existing' });
      operations.push({ kind: 'attribute-value', normalizedValue, id: value.id, action: createValue ? (mode === 'apply' ? 'created-with-product' : 'would-create') : 'reuse-existing' });
      const associationId = stableId(`association:${planned.productId}:${definition.id}`);
      if (await tx.productAttribute.findUnique({ where: { id: associationId }, select: { id: true } })) throw new Error('Product attribute identity conflicts with another record.');
      operations.push({ kind: 'product-attribute', productId: planned.productId, id: associationId, action: mode === 'apply' ? 'created-with-product' : 'would-create' });
    }
    if (mode === 'dry-run') continue;
    const runner = { transaction: (callback) => callback(transactionAdapter(tx, planned)) };
    const result = await createAdminProductCore(planned.input, runner);
    if (result.kind !== 'created' || result.item.id !== planned.productId || result.item.isActive) throw new Error('Product creation failed or was not hidden.');
    if (planned.source.attribute) {
      const update = adminProductUpdateSchema.parse({ id: planned.productId, expectedUpdatedAt: result.item.updatedAt, attributeConfiguration: { createMissing: true, items: [{ nameAr: planned.source.attribute.nameAr, valueAr: planned.source.attribute.valueAr, sortOrder: 0 }] } });
      const updated = await updateAdminProductMetadataCore(update, runner);
      if (updated.kind !== 'updated') throw new Error('Attribute association failed.');
    }
  }
  for (const offer of plan.offers) {
    const existing = await tx.offer.findUnique({ where: { id: offer.id } });
    if (existing) {
      if (existing.productId !== offer.input.productId || existing.titleAr !== offer.input.titleAr || existing.titleEn !== offer.input.titleEn || existing.descriptionAr !== null || existing.descriptionEn !== null || existing.isExclusive !== false || existing.sortOrder !== 0 || existing.priceUsdCents !== offer.input.priceUsdCents || !existing.isEnabled || existing.startsAt.toISOString() !== new Date(offer.input.startsAt).toISOString() || existing.endsAt.toISOString() !== new Date(offer.input.endsAt).toISOString()) throw new Error('Offer identity conflicts with a modified record.');
      operations.push({ kind: 'offer', key: offer.source.key, id: offer.id, action: 'skip-deterministic-id-matching-fields' });
      continue;
    }
    const overlap = await tx.offer.findFirst({ where: { productId: offer.input.productId, isEnabled: true, startsAt: { lt: new Date(offer.input.endsAt) }, endsAt: { gt: new Date(offer.input.startsAt) } }, select: { id: true } });
    if (overlap) throw new Error('Offer window conflicts with an existing enabled offer.');
    operations.push({ kind: 'offer', key: offer.source.key, id: offer.id, productId: offer.input.productId, priceUsdCents: offer.input.priceUsdCents, startsAt: offer.input.startsAt, endsAt: offer.input.endsAt, stateAtPreview: offerState({ isEnabled: true, startsAt: new Date(offer.input.startsAt), endsAt: new Date(offer.input.endsAt) }, new Date()), action: mode === 'apply' ? 'created-for-hidden-product' : 'would-create-for-hidden-product', provenance: offer.source.provenance });
    if (mode === 'dry-run') continue;
    const offerDelegate = { findUnique: (...args) => tx.offer.findUnique(...args), findFirst: (...args) => tx.offer.findFirst(...args), updateMany: (...args) => tx.offer.updateMany(...args), create: (args) => tx.offer.create({ ...args, data: { ...args.data, id: offer.id } }) };
    const result = await saveOffer({ transaction: (callback) => callback({ product: tx.product, offer: offerDelegate }) }, offer.input, new Date());
    if (result.kind !== 'created' || result.item.id !== offer.id) throw new Error('Offer creation failed.');
  }
  return { scope: plan.scope, operations, notApplied: plan.omitted };
}

export function verifyOptions(options, digest, now = Date.now()) {
  const age = now - Date.parse(options.get('--snapshot-created-at') ?? '');
  if (!['draft-products-only', 'draft-products-and-offers'].includes(options.get('--scope')) || options.get('--approved-sha256') !== digest || options.get('--target-confirmed') !== target || !/^snap-[a-z0-9-]+$/u.test(options.get('--snapshot-id') ?? '') || !Number.isFinite(age) || age < 0 || age > 30 * 60 * 1000 || options.get('--maintenance-confirmed') !== 'yes') throw new Error('Apply requires the reviewed scope, digest, verified target, recent snapshot and maintenance window.');
}
async function checksums() {
  const root = resolve('prisma/migrations'), names = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  if (JSON.stringify(names) !== JSON.stringify(migrationNames)) throw new Error('Unexpected migration inventory.');
  return Object.fromEntries(await Promise.all(names.map(async (name) => [name, hash(await readFile(resolve(root, name, 'migration.sql')))])));
}
async function verifyTarget(tx, localChecksums, applying) {
  const rows = await tx.$queryRaw`SELECT current_database() AS database_name, current_setting('neon.project_id', true) AS project_id, current_setting('neon.branch_id', true) AS branch_id, current_setting('neon.endpoint_id', true) AS endpoint_id`;
  const value = rows[0];
  if (value?.database_name !== database || value?.project_id !== project || value?.branch_id !== branch || value?.endpoint_id !== endpoint) throw new Error('Database identity mismatch.');
  const history = await tx.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY migration_name`;
  const allowedLength = applying ? [8] : [6, 8];
  if (!allowedLength.includes(history.length) || history.some((item, index) => item.migration_name !== migrationNames[index] || !item.finished_at || item.rolled_back_at || item.checksum !== localChecksums[item.migration_name])) throw new Error('Migration history differs from expected.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const options = new Map(process.argv.slice(2).map((arg) => { const index = arg.indexOf('='); return index < 0 ? [arg, ''] : [arg.slice(0, index), arg.slice(index + 1)]; }));
  const allowed = new Set(['--manifest', '--apply', '--scope', '--approved-sha256', '--target-confirmed', '--snapshot-id', '--snapshot-created-at', '--maintenance-confirmed']);
  if ([...options.keys()].some((key) => !allowed.has(key)) || !options.has('--manifest')) throw new Error('Provide --manifest and documented options only.');
  const path = await realpath(resolve(options.get('--manifest'))), subpath = relative(await realpath(resolve('data')), path);
  if (!subpath || isAbsolute(subpath) || subpath === '..' || subpath.startsWith(`..${sep}`) || !subpath.endsWith('.json')) throw new Error('Manifest must be a JSON file under data/.');
  const raw = await readFile(path), digest = hash(raw);
  let plan; try { plan = compileDraftPlan(JSON.parse(raw.toString('utf8').replace(/^\uFEFF/u, '')), options.get('--scope') || 'draft-products-only'); } catch { throw new Error('Manifest validation failed.'); }
  const applying = options.has('--apply');
  if (options.get('--target-confirmed') !== target) throw new Error('Independently verify and confirm the exact Neon target before connecting.');
  if (applying) verifyOptions(options, digest);
  const local = dotenv.parse(await readFile(resolve('.env'))); let url;
  try { url = new URL(local.DATABASE_URL_UNPOOLED); } catch { throw new Error('Direct database configuration is invalid.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname.split('.')[0] !== endpoint || decodeURIComponent(url.pathname.slice(1)) !== database) throw new Error('Unexpected direct database target.');
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: local.DATABASE_URL_UNPOOLED }) });
  let phase = 'start-transaction';
  try {
    const result = await client.$transaction(async (tx) => {
      phase = 'set-read-only';
      if (!applying) {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        const state = await tx.$queryRaw`SHOW transaction_read_only`;
        if (state[0]?.transaction_read_only !== 'on') throw new Error('Read-only transaction was not established.');
      }
      phase = 'verify-target';
      await verifyTarget(tx, await checksums(), applying);
      phase = 'evaluate-plan';
      return executeDraftPlan(tx, plan, applying ? 'apply' : 'dry-run');
    }, { isolationLevel: applying ? 'Serializable' : 'RepeatableRead', maxWait: 15000, timeout: 30000 });
    const report = { mode: applying ? 'apply' : 'dry-run', target, manifestSha256: digest, ...(applying ? { operatorAttestedSnapshotId: options.get('--snapshot-id') } : {}), ...result };
    if (applying) {
      const receiptPath = resolve(`.env.prelaunch-drafts-${digest}-${Date.now()}.json`);
      try { await writeFile(receiptPath, JSON.stringify(report, null, 2), { flag: 'wx' }); }
      catch { console.error('Transaction completed but the receipt could not be saved; inspect deterministic IDs before retrying.'); process.exitCode = 1; }
    }
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    const code = typeof error?.code === 'string' && /^P\d{4}$/u.test(error.code) ? error.code : undefined;
    const sqlState = typeof error?.meta?.code === 'string' && /^[0-9A-Z]{5}$/u.test(error.meta.code) ? error.meta.code : undefined;
    const safeMessages = new Set(['Database identity mismatch.', 'Migration history differs from expected.', 'Category identity or visibility changed.', 'Existing brand identity or visibility changed.', 'Brand slug conflicts with an unrelated record.', 'Product slug belongs to a different or modified record.', 'Product creation failed or was not hidden.', 'Attribute association failed.']);
    const diagnostic = typeof error?.message === 'string' ? ['closed', 'expired', 'timeout', 'read-only', 'read only', 'transaction'].filter((term) => error.message.toLowerCase().includes(term)) : [];
    console.error(JSON.stringify({ status: 'stopped', phase, code, sqlState, diagnostic, reason: safeMessages.has(error?.message) ? error.message : 'Operation failed; inspect deterministic IDs and target before retrying.' }));
    process.exitCode = 1;
  }
  finally { await client.$disconnect(); }
}
