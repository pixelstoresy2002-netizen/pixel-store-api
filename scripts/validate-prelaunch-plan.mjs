import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { adminProductCreateSchema } from '../src/lib/admin-product-contract.ts';
import { adminOfferCreateSchema } from '../src/lib/admin-offer-contract.ts';
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const variant = z.object({ value: z.string().min(1).max(120), priceUsdCents: z.number().int().min(0).max(100000000), stockStatus: z.enum(['IN_STOCK','ON_REQUEST','OUT_OF_STOCK']) }).strict();
const item = z.object({ action: z.enum(['create-if-absent','create-if-absent-hidden']), slug, nameAr: z.string().min(1), brandSlug: slug, categorySlug: slug, temporaryPriceUsdCents: z.number().int().min(0).optional(), temporaryAvailability: z.enum(['IN_STOCK','ON_REQUEST','OUT_OF_STOCK']).optional(), temporaryBasePriceUsdCents: z.number().int().min(0).optional(), axisName: z.string().optional(), variants: z.array(variant).min(1).max(100).optional(), attribute: z.object({ nameAr: z.string().min(1), valueAr: z.string().min(1) }).strict().optional(), provenance: z.string().min(1), mediaStatus: z.literal('missing-rights-and-upload') }).strict();
const offerPlan = z.union([
 z.object({ action: z.literal('plan-only'), productSlug: slug, temporaryPriceUsdCents: z.number().int().min(0), window: z.string().min(1), status: z.literal('not-ready') }).strict(),
 z.object({ action: z.literal('create-if-absent'), key: slug, productSlug: slug, titleAr: z.string().min(1), titleEn: z.string().min(1), temporaryPriceUsdCents: z.number().int().min(0), startsAt: z.string(), endsAt: z.string(), status: z.literal('temporary'), provenance: z.string().min(1) }).strict(),
]);
const schema = z.object({ kind: z.literal('planned-prelaunch-temporary'), status: z.literal('planning-only-not-applied'), target: z.object({ provider: z.literal('Neon'), projectId: z.string().min(1), branchId: z.string().min(1), database: z.string().min(1), verification: z.string().min(1) }).strict(), policy: z.string().min(1), categories: z.array(z.object({ action: z.literal('reuse'), slug, observedId: z.uuid() }).strict()).min(1), brands: z.array(z.object({ action: z.enum(['reuse','create-if-absent']), slug, observedId: z.uuid().optional(), name: z.string().optional() }).strict()).min(1), products: z.array(item).min(1), offers: z.array(offerPlan), banners: z.array(z.never()), services: z.array(z.never()), media: z.array(z.never()), customerRequests: z.array(z.never()), missing: z.array(z.string().min(1)).min(1) }).strict();
export function validatePrelaunchPlan(value) {
 const plan = schema.parse(value), categories = new Map(plan.categories.map(x => [x.slug,x]));
 const brands = new Map(plan.brands.map(x => [x.slug,x]));
 const productSlugs = new Set();
 if (categories.size !== plan.categories.length || brands.size !== plan.brands.length) throw new Error('Duplicate taxonomy slug');
 for (const p of plan.products) {
  if (productSlugs.has(p.slug)) throw new Error('Duplicate product slug'); productSlugs.add(p.slug);
  const category=categories.get(p.categorySlug), brand=brands.get(p.brandSlug);
  if (!category || !brand) throw new Error('Unresolved taxonomy slug');
  const isVariant = p.action === 'create-if-absent-hidden';
  if (isVariant !== !!p.variants || (isVariant && (!p.axisName || p.temporaryBasePriceUsdCents === undefined)) || (!isVariant && (p.temporaryPriceUsdCents === undefined || !p.temporaryAvailability))) throw new Error('Incomplete product plan');
  adminProductCreateSchema.parse({ slug:p.slug, nameAr:p.nameAr, priceUsdCents:isVariant?p.temporaryBasePriceUsdCents:p.temporaryPriceUsdCents, categoryId:category.observedId, brandId:brand.observedId ?? '22222222-2222-4222-8222-222222222222', ...(isVariant?{ variantConfiguration:{enabled:true,axisName:p.axisName,variants:p.variants.map((v,index)=>({...v,sortOrder:index,isActive:true}))} }:{}) });
 }
 const offerKeys = new Set(), windows = new Map();
 for (const offer of plan.offers) {
  if (!productSlugs.has(offer.productSlug)) throw new Error('Unresolved offer product');
  if (offer.action !== 'create-if-absent') continue;
  if (offerKeys.has(offer.key)) throw new Error('Duplicate offer key'); offerKeys.add(offer.key);
  const product = plan.products.find((entry) => entry.slug === offer.productSlug);
  if (product.action !== 'create-if-absent' || offer.temporaryPriceUsdCents >= product.temporaryPriceUsdCents) throw new Error('Offer needs a discounted simple product');
  adminOfferCreateSchema.parse({ productId:'11111111-1111-4111-8111-111111111111', titleAr:offer.titleAr, titleEn:offer.titleEn, priceUsdCents:offer.temporaryPriceUsdCents, startsAt:offer.startsAt, endsAt:offer.endsAt, isEnabled:true });
  const list = windows.get(offer.productSlug) ?? [], start = Date.parse(offer.startsAt), end = Date.parse(offer.endsAt);
  if (list.some((entry) => start < entry.end && end > entry.start)) throw new Error('Overlapping offer windows');
  list.push({start,end}); windows.set(offer.productSlug,list);
 }
 return { kind:plan.kind, status:plan.status, products:plan.products.length, offersPlanned:plan.offers.length, media:plan.media.length, databaseWrites:0, missing:plan.missing };
}
if(process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
 if(process.argv.slice(2).some(x=>x!=='--dry-run')) throw new Error('Only --dry-run is implemented; no database writes are supported.');
 const plan=JSON.parse((await readFile(new URL('../data/prelaunch-planned-manifest.json',import.meta.url),'utf8')).replace(/^\uFEFF/,''));
 console.log(JSON.stringify(validatePrelaunchPlan(plan),null,2));
}
