import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { convertUsdCentsToSyp } from './data/money.ts';

const DUPLICATE_WINDOW_MS = 45_000;
const productSelect = { id: true, sku: true, nameAr: true, nameEn: true, priceUsdCents: true, stockStatus: true, variantAxisName: true, variants: { select: { id: true, value: true, priceUsdCents: true, stockStatus: true, isActive: true } } } as const satisfies Prisma.ProductSelect;
const settingsSelect = { usdToSypRate: true } as const satisfies Prisma.SiteSettingsSelect;
const requestSelect = { id: true } as const satisfies Prisma.CustomerRequestSelect;
const offerSelect = { priceUsdCents: true } as const satisfies Prisma.OfferSelect;
export type CustomerInterestProduct = Prisma.ProductGetPayload<{ select: typeof productSelect }>;
export const customerInterestInputSchema = z.object({ productId: z.uuid(), variantId: z.uuid().optional(), customerName: z.string().trim().min(2).max(100), customerPhone: z.string().trim().min(7).max(32).regex(/^[0-9+\s().-]+$/u).refine((value) => value.replace(/\D/g, '').length >= 7 && /[1-9]/u.test(value) && (!value.includes('+') || (value.startsWith('+') && value.indexOf('+', 1) === -1))).transform((value) => value.startsWith('+') ? `+${value.replace(/\D/g, '')}` : value.replace(/\D/g, '')), note: z.string().trim().max(1000).transform((value) => value || undefined) });
export type CustomerInterestInput = z.input<typeof customerInterestInputSchema>;
export type CustomerInterestResult = { status: 'success'; priceUsdCents: number; variantId?: string } | { status: 'validation-error' | 'unavailable' | 'duplicate' | 'rate-limited' | 'variant-required' | 'variant-invalid' | 'variant-unavailable' | 'error' };
export type CustomerInterestTransaction = {
  inquiryGuard: { claim(phone: string): Promise<'allowed' | 'limited'> };
  product: { findFirst(args: { where: Prisma.ProductWhereInput; select: typeof productSelect }): Promise<CustomerInterestProduct | null> };
  siteSettings: { findFirst(args: { orderBy: Prisma.SiteSettingsOrderByWithRelationInput; select: typeof settingsSelect }): Promise<Prisma.SiteSettingsGetPayload<{ select: typeof settingsSelect }> | null> };
  customerRequest: {
    findFirst(args: { where: Prisma.CustomerRequestWhereInput; select: typeof requestSelect }): Promise<Prisma.CustomerRequestGetPayload<{ select: typeof requestSelect }> | null>;
    create(args: Prisma.CustomerRequestCreateArgs): Promise<unknown>;
  };
  offer: { findFirst(args: { where: Prisma.OfferWhereInput; orderBy: Prisma.OfferOrderByWithRelationInput[]; select: typeof offerSelect }): Promise<Prisma.OfferGetPayload<{ select: typeof offerSelect }> | null> };
};
export type CustomerInterestRunner = { transaction<T>(callback: (tx: CustomerInterestTransaction) => Promise<T>, options: { isolationLevel: 'RepeatableRead' }): Promise<T> };
export function customerInterestFailure(status: Exclude<CustomerInterestResult['status'], 'success'>) {
  if (status === 'variant-required') return { httpStatus: 400, code: 'VARIANT_SELECTION_REQUIRED' };
  if (status === 'variant-invalid') return { httpStatus: 400, code: 'INVALID_VARIANT_SELECTION' };
  if (status === 'variant-unavailable') return { httpStatus: 409, code: 'VARIANT_UNAVAILABLE' };
  if (status === 'unavailable') return { httpStatus: 404, code: 'PRODUCT_UNAVAILABLE' };
  if (status === 'duplicate') return { httpStatus: 409, code: 'DUPLICATE_REQUEST' };
  if (status === 'rate-limited') return { httpStatus: 429, code: 'RATE_LIMITED' };
  if (status === 'validation-error') return { httpStatus: 400, code: 'VALIDATION_ERROR' };
  return { httpStatus: 503, code: 'REQUEST_UNAVAILABLE' };
}

function isSerializationConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false;
  if (error.code === 'P2034') return true;
  if (error.code !== 'P2010' || !('meta' in error) || !error.meta || typeof error.meta !== 'object') return false;
  if ('code' in error.meta && error.meta.code === '40001') return true;
  if (!('driverAdapterError' in error.meta) || !error.meta.driverAdapterError || typeof error.meta.driverAdapterError !== 'object') return false;
  const adapter = error.meta.driverAdapterError;
  if (!('cause' in adapter) || !adapter.cause || typeof adapter.cause !== 'object') return false;
  return 'originalCode' in adapter.cause && adapter.cause.originalCode === '40001';
}

export async function submitCustomerInterestCore(input: CustomerInterestInput, runner: CustomerInterestRunner): Promise<CustomerInterestResult> {
  const parsed = customerInterestInputSchema.safeParse(input); if (!parsed.success) return { status: 'validation-error' };
  for (let attempt = 0; attempt < 3; attempt++) try { const result = await runner.transaction(async (tx) => {
    if (await tx.inquiryGuard.claim(parsed.data.customerPhone) === 'limited') return { kind: 'rate-limited' as const };
    const product = await tx.product.findFirst({ where: { id: parsed.data.productId, isActive: true, category: { isActive: true }, brand: { isActive: true } }, select: productSelect });
    if (!product) return { kind: 'unavailable' as const };
    if (!product.variantAxisName && product.stockStatus === 'OUT_OF_STOCK') return { kind: 'unavailable' as const };
    const selected = product.variantAxisName ? product.variants.find((v) => v.id === parsed.data.variantId) : undefined;
    if (product.variantAxisName && !parsed.data.variantId) return { kind: 'variant-required' as const };
    if (!product.variantAxisName && parsed.data.variantId) return { kind: 'variant-invalid' as const };
    if (product.variantAxisName && (!selected || !selected.isActive)) return { kind: 'variant-invalid' as const };
    if (selected?.stockStatus === 'OUT_OF_STOCK') return { kind: 'variant-unavailable' as const };
    const settings = await tx.siteSettings.findFirst({ orderBy: { createdAt: 'asc' }, select: settingsSelect });
    if (!settings || !Number.isSafeInteger(settings.usdToSypRate) || settings.usdToSypRate <= 0) return { kind: 'error' as const };
    if (await tx.customerRequest.findFirst({ where: { productId: product.id, customerPhone: parsed.data.customerPhone, variantIdSnapshot: selected?.id ?? null, createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) } }, select: requestSelect })) return { kind: 'duplicate' as const };
    const now = new Date();
    const offer = product.variantAxisName ? null : await tx.offer.findFirst({
      where: { productId: product.id, isEnabled: true, startsAt: { lte: now }, endsAt: { gt: now }, priceUsdCents: { lt: product.priceUsdCents } },
      orderBy: [{ priceUsdCents: 'asc' }, { startsAt: 'desc' }],
      select: offerSelect,
    });
    const price = selected?.priceUsdCents ?? offer?.priceUsdCents ?? product.priceUsdCents;
    await tx.customerRequest.create({ data: { customerName: parsed.data.customerName, customerPhone: parsed.data.customerPhone, note: parsed.data.note, productId: product.id, productNameArSnapshot: product.nameAr, productNameEnSnapshot: product.nameEn ?? product.nameAr, productSkuSnapshot: product.sku, variantIdSnapshot: selected?.id ?? null, variantAxisNameSnapshot: product.variantAxisName, variantValueSnapshot: selected?.value ?? null, usdPriceCentsSnapshot: price, usdRateSnapshot: settings.usdToSypRate, sypPriceSnapshot: convertUsdCentsToSyp(price, settings.usdToSypRate), status: 'NEW' } });
    return { kind: 'success' as const, priceUsdCents: price, ...(selected ? { variantId: selected.id } : {}) };
  }, { isolationLevel: 'RepeatableRead' }); return result.kind === 'success' ? { status: 'success', priceUsdCents: result.priceUsdCents, ...(result.variantId ? { variantId: result.variantId } : {}) } : { status: result.kind }; } catch (error) {
    if (!isSerializationConflict(error) || attempt === 2) return { status: 'error' };
  }
  return { status: 'error' };
}
