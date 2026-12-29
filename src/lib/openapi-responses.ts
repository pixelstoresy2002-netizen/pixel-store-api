const str = { type: 'string' } as const;
const nullableString = { type: ['string', 'null'] } as const;
const num = { type: 'integer' } as const;
const bool = { type: 'boolean' } as const;
const dt = { type: 'string', format: 'date-time' } as const;
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const arr = (items: object) => ({ type: 'array', items });
const obj = (properties: Record<string, object>, optional: string[] = []) => ({ type: 'object', properties, required: Object.keys(properties).filter(k => !optional.includes(k)) });
const localized = obj({ ar: str, en: str });
const representative = obj({ priceUsdCents: { type: ['integer', 'null'] }, stockStatus: ref('StockStatus'), hasAvailableVariant: bool });
const publicVariantFamily = obj({ enabled: bool, axisName: nullableString, representative, defaultSelectionId: nullableString });
const productFields = {
  id: str, slug: str, sku: str, name: ref('BilingualText'), description: ref('BilingualText'), categoryId: str, subcategoryId: str, brandId: str,
  useCaseIds: arr(str), priceUsd: { type: 'number', description: 'USD display value, not cents.' }, condition: ref('ProductCondition'), availability: ref('StockStatus'),
  primaryImage: str, secondaryImage: str, galleryImages: arr(str), isBestSeller: bool, isNewArrival: bool, isFeatured: bool, isActive: bool,
  laptopSpecs: obj({ processor: str, memory: str, storage: str, display: str }), specs: { ...arr(obj({ label: ref('BilingualText'), value: ref('BilingualText') })), description: 'Legacy specifications require nonempty Arabic labels and values. Missing or empty English text falls back to Arabic without translation.' },
  attributes: arr(ref('PublicAttribute')), variants: ref('PublicVariantFamily'), createdAt: dt, updatedAt: dt,
};
const categoryBase = { id: str, slug: str, name: ref('BilingualText'), description: ref('BilingualText'), imageUrl: nullableString, sortOrder: num };
const service = obj({ id: str, slug: str, name: ref('BilingualText'), shortDescription: ref('BilingualText'), description: ref('BilingualText'), highlights: {}, workflowSteps: {}, isFeatured: bool, images: arr(obj({ url: str, alt: ref('BilingualText'), sortOrder: num })) });
const adminAttributeText = obj({ ar: str, en: nullableString });
const adminVariant = obj({ id: str, value: str, priceUsdCents: num, stockStatus: ref('StockStatus'), imageId: nullableString, imageUrl: nullableString, sortOrder: num, isActive: bool, createdAt: dt, updatedAt: dt });
const adminProduct = obj({
  id: str, sku: str, slug: str, name: ref('BilingualText'), description: ref('BilingualText'), category: obj({ id: str, slug: str, name: ref('BilingualText') }), brand: obj({ id: str, slug: str, name: str }),
  condition: ref('ProductCondition'), isActive: bool, stockStatus: ref('StockStatus'), priceUsdCents: num,
  laptopSpecs: { anyOf: [obj({ processor: nullableString, memory: nullableString, storage: nullableString, display: nullableString }), { type: 'null' }] },
  variants: obj({ enabled: bool, axisName: nullableString, items: arr(adminVariant), representative: { anyOf: [representative, { type: 'null' }] } }),
  attributes: arr(obj({ id: str, definitionId: str, valueId: str, name: adminAttributeText, value: adminAttributeText, sortOrder: num, createdAt: dt, updatedAt: dt })),
  useCaseTags: arr(obj({ id: str, slug: str, name: ref('BilingualText') })),
  merchandising: obj({ isBestSeller: bool, isNewArrival: bool, isFeatured: bool, sortOrder: num }),
  images: arr(obj({ id: str, url: str, alt: obj({ ar: nullableString, en: nullableString }), sortOrder: num })), createdAt: dt, updatedAt: dt,
});
const request = obj({ id: str, customerName: str, customerPhone: str, note: nullableString, adminNotes: nullableString, productId: nullableString, productName: ref('BilingualText'), productSku: str,
  variant: { anyOf: [obj({ id: str, axisName: str, value: str }), { type: 'null' }] }, usdPriceCentsSnapshot: num, usdRateSnapshot: num, sypPriceSnapshot: { type: 'string', pattern: '^-?[0-9]+$', description: 'SYP integer encoded as a decimal string.' },
  status: { type: 'string', enum: ['NEW', 'CONTACTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] }, createdAt: dt, updatedAt: dt });
const pagination = obj({ page: num, limit: num, total: num, totalPages: num });
const categoryReference = obj({ id: str, parentId: nullableString, slug: str, nameAr: str, nameEn: str, isActive: bool, sortOrder: num });
const brandReference = obj({ id: str, slug: str, name: str, isActive: bool, sortOrder: num });
export const responseSchemas = {
  BilingualText: localized,
  StockStatus: { type: 'string', enum: ['IN_STOCK', 'OUT_OF_STOCK', 'ON_REQUEST'] },
  ProductCondition: { type: 'string', enum: ['NEW', 'USED'] },
  Pagination: pagination,
  PublicVariantFamily: publicVariantFamily,
  PublicAttribute: obj({ id: str, definitionId: str, valueId: str, name: ref('BilingualText'), value: ref('BilingualText'), sortOrder: num }),
  CatalogProduct: obj(productFields, ['subcategoryId', 'laptopSpecs']),
  ProductDetail: obj({ ...productFields, priceUsdCents: { type: ['integer', 'null'] }, effectivePriceUsdCents: { type: ['integer', 'null'] },
    variantSelection: obj({ enabled: bool, axisName: nullableString, representative, defaultSelectionId: nullableString, items: arr(obj({ id: str, value: str, priceUsdCents: num, stockStatus: ref('StockStatus'), requestable: bool, imageUrl: str, sortOrder: num })) }),
    activeOffer: obj({ id: str, title: ref('BilingualText'), description: ref('BilingualText'), priceUsdCents: num, startsAt: dt, endsAt: dt }),
  }, ['subcategoryId', 'laptopSpecs', 'activeOffer']),
  CatalogData: obj({ items: arr(ref('CatalogProduct')), pagination: ref('Pagination'), attributeFilters: arr(obj({ id: str, name: ref('BilingualText'), values: arr(obj({ id: str, value: ref('BilingualText') })) })) }),
  PublicService: service,
  PublicOffer: obj({ id: str, title: ref('BilingualText'), description: ref('BilingualText'), priceUsdCents: num, basePriceUsdCents: num, savingsUsdCents: num, startsAt: dt, endsAt: dt, product: obj({ id: str, slug: str, sku: str, name: ref('BilingualText') }) }),
  PublicContent: obj({
    catalog: obj({ categories: arr(obj({ ...categoryBase, parent: { anyOf: [obj({ id: str, slug: str, name: ref('BilingualText') }), { type: 'null' }] }, children: arr(obj(categoryBase)), useCaseTags: arr(obj({ id: str, slug: str, name: ref('BilingualText') })), productCount: num })),
      brands: arr(obj({ id: str, slug: str, name: str, description: ref('BilingualText'), logoUrl: nullableString, websiteUrl: nullableString, sortOrder: num })),
      useCaseTags: arr(obj({ id: str, slug: str, name: ref('BilingualText'), description: ref('BilingualText'), sortOrder: num, categorySlugs: arr(str) })) }),
    homepage: obj({ banners: arr(obj({ id: str, kind: { type: 'string', enum: ['HERO', 'PROMO'] }, title: ref('BilingualText'), subtitle: ref('BilingualText'), imageUrl: str, destinationUrl: nullableString, destinationLabel: ref('BilingualText') })), featuredProducts: arr(ref('CatalogProduct')) }),
    offers: arr(ref('PublicOffer')), services: arr(ref('PublicService')),
    settings: { anyOf: [obj({ storeName: ref('BilingualText'), storeDescription: ref('BilingualText'), usdToSypRate: num, contact: obj({ phone: nullableString, whatsapp: nullableString, email: nullableString, address: ref('BilingualText'), facebook: nullableString, instagram: nullableString }) }), { type: 'null' }] },
  }, ['catalog', 'homepage', 'offers', 'services', 'settings']),
  AdminProduct: adminProduct,
  AdminProductList: obj({ items: arr(ref('AdminProduct')), pagination: ref('Pagination'), references: obj({ categories: arr(categoryReference), brands: arr(brandReference) }) }, ['references']),
  AdminAttributeReferences: obj({ items: arr(obj({ definitionId: str, valueId: str, name: adminAttributeText, value: adminAttributeText })), pagination: ref('Pagination') }),
  AdminAnalytics: obj({ products: obj({ total: num, active: num }), customerRequests: obj({ total: num, byStatus: obj({ NEW: num, CONTACTED: num, IN_PROGRESS: num, COMPLETED: num, CANCELLED: num }) }), offers: obj({ active: num }), services: obj({ active: num }), asOf: dt }),
  AdminSettings: obj({ id: str, storeNameAr: str, storeNameEn: str, storeDescriptionAr: nullableString, storeDescriptionEn: nullableString, usdToSypRate: num, phone: nullableString, whatsapp: nullableString, email: nullableString, addressAr: nullableString, addressEn: nullableString, facebook: nullableString, instagram: nullableString, createdAt: dt, updatedAt: dt }),
  AdminService: obj({ id: str, slug: str, nameAr: str, nameEn: str, descriptionAr: str, descriptionEn: str, shortDescriptionAr: nullableString, shortDescriptionEn: nullableString, highlights: {}, workflowSteps: {}, isActive: bool, isFeatured: bool, sortOrder: num, createdAt: dt, updatedAt: dt, images: arr(obj({ id: str, url: str, altAr: nullableString, altEn: nullableString, sortOrder: num })) }),
  AdminServiceList: obj({ items: arr(ref('AdminService')), pagination: ref('Pagination') }),
  AdminOffer: obj({ id: str, productId: str, titleAr: str, titleEn: str, descriptionAr: nullableString, descriptionEn: nullableString, priceUsdCents: num, startsAt: dt, endsAt: dt, isEnabled: bool, isExclusive: bool, sortOrder: num, createdAt: dt, updatedAt: dt, state: { type: 'string', enum: ['DISABLED', 'SCHEDULED', 'ACTIVE', 'EXPIRED'] } }),
  AdminOfferList: obj({ items: arr(ref('AdminOffer')), pagination: ref('Pagination'), asOf: dt }),
  AdminMediaRecord: obj({ id: str, publicId: str, url: nullableString, mimeType: str, sizeBytes: num, status: { type: 'string', enum: ['PENDING', 'READY', 'DELETE_PENDING'] }, createdAt: dt, updatedAt: dt }),
  AdminMediaList: obj({ items: arr(ref('AdminMediaRecord')), pagination: ref('Pagination') }),
  AdminMediaCreated: obj({ id: str, publicId: str, url: str, mimeType: str, sizeBytes: num }),
  AdminBanner: obj({ id: str, kind: { type: 'string', enum: ['HERO', 'PROMO'] }, titleAr: str, titleEn: str, subtitleAr: nullableString, subtitleEn: nullableString, imageUrl: str, imagePublicId: str, destinationUrl: nullableString, destinationLabelAr: nullableString, destinationLabelEn: nullableString, isActive: bool, sortOrder: num, createdAt: dt, updatedAt: dt }),
  AdminBannerList: obj({ items: arr(ref('AdminBanner')), pagination: ref('Pagination') }),
  AdminTaxonomyList: { oneOf: [
    obj({ kind: { const: 'categories' }, items: arr(obj({ id: str, slug: str, nameAr: str, nameEn: str, parentId: nullableString, isActive: bool, sortOrder: num, createdAt: dt, updatedAt: dt, _count: obj({ products: num, children: num }) })), pagination: ref('Pagination') }),
    obj({ kind: { const: 'brands' }, items: arr(obj({ id: str, slug: str, name: str, isActive: bool, sortOrder: num, createdAt: dt, updatedAt: dt, _count: obj({ products: num }) })), pagination: ref('Pagination') }),
    obj({ kind: { const: 'use-case-tags' }, items: arr(obj({ id: str, slug: str, nameAr: str, nameEn: str, categoryIds: arr(str), isActive: bool, sortOrder: num, createdAt: dt, updatedAt: dt, _count: obj({ products: num, categories: num }) })), pagination: ref('Pagination') }),
  ] },
  AdminTaxonomyRecord: { anyOf: [
    obj({ id: str, slug: str, nameAr: str, nameEn: str, parentId: nullableString, descriptionAr: nullableString, descriptionEn: nullableString, imageUrl: nullableString, imagePublicId: nullableString, isActive: bool, sortOrder: num, createdAt: dt, updatedAt: dt }),
    obj({ id: str, slug: str, name: str, normalizedName: str, descriptionAr: nullableString, descriptionEn: nullableString, logoUrl: nullableString, logoPublicId: nullableString, websiteUrl: nullableString, isActive: bool, sortOrder: num, createdAt: dt, updatedAt: dt }),
    obj({ id: str, slug: str, nameAr: str, nameEn: str, descriptionAr: nullableString, descriptionEn: nullableString, isActive: bool, sortOrder: num, createdAt: dt, updatedAt: dt }),
  ] },
  AdminCustomerRequest: request,
  AdminCustomerRequestList: obj({ items: arr(ref('AdminCustomerRequest')), pagination: ref('Pagination') }),
  InquirySuccess: obj({ status: { const: 'success' }, priceUsdCents: num, variantId: str }, ['variantId']),
  BetterAuthSessionResponse: { anyOf: [obj({
    session: obj({ id: str, createdAt: dt, updatedAt: dt, userId: str, expiresAt: dt, token: str, ipAddress: nullableString, userAgent: nullableString }, ['ipAddress', 'userAgent']),
    user: obj({ id: str, createdAt: dt, updatedAt: dt, email: str, emailVerified: bool, name: str, image: nullableString }, ['image']),
  }), { type: 'null' }], description: 'Response of the get-session subpath. Other Better Auth subpaths have provider-defined responses.' },
};
export const responseRef = ref;
export const responseObject = obj;
