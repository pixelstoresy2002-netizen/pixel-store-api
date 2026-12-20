import { randomUUID } from 'node:crypto';

import { mapProduct } from '@/lib/data/design-adapters';
import {
  mapPublicBanners,
  mapPublicCatalog,
  mapPublicOffer,
  mapPublicService,
  publicContentSectionsFromSearchParams,
} from '@/lib/data/public-content-contract';
import { getPublicContent } from '@/lib/data/public-content-queries';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';

function json(body: unknown, requestId: string, status = 200) {
  return Response.json(body, { status, headers: { 'x-request-id': requestId } });
}

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    const sections = publicContentSectionsFromSearchParams(new URL(request.url).searchParams);
    const result = await getPublicContent(sections);
    const data: Record<string, unknown> = {};

    if (result.catalog) data.catalog = mapPublicCatalog(result.catalog as Parameters<typeof mapPublicCatalog>[0]);
    if (result.homepage) {
      const homepage = result.homepage as {
        banners: Parameters<typeof mapPublicBanners>[0];
        featuredProducts: Parameters<typeof mapProduct>[0][];
      };
      data.homepage = {
        banners: mapPublicBanners(homepage.banners),
        featuredProducts: homepage.featuredProducts.map(mapProduct),
      };
    }
    if (result.offers) data.offers = (result.offers as Parameters<typeof mapPublicOffer>[0][]).map(mapPublicOffer);
    if (result.services) data.services = (result.services as Parameters<typeof mapPublicService>[0][]).map(mapPublicService);
    if ('settings' in result) {
      const settings = result.settings as {
        storeNameAr: string; storeNameEn: string; storeDescriptionAr: string | null; storeDescriptionEn: string | null;
        usdToSypRate: number; phone: string | null; whatsapp: string | null; email: string | null;
        addressAr: string | null; addressEn: string | null; facebook: string | null; instagram: string | null;
      } | null;
      data.settings = settings ? {
        storeName: { ar: settings.storeNameAr, en: settings.storeNameEn },
        storeDescription: { ar: settings.storeDescriptionAr ?? '', en: settings.storeDescriptionEn ?? '' },
        usdToSypRate: settings.usdToSypRate,
        contact: {
          phone: settings.phone, whatsapp: settings.whatsapp, email: settings.email,
          address: { ar: settings.addressAr ?? '', en: settings.addressEn ?? '' },
          facebook: settings.facebook, instagram: settings.instagram,
        },
      } : null;
    }
    return json(publicApiSuccess(requestId, data), requestId);
  } catch {
    return json(publicApiError(requestId, {
      code: 'PUBLIC_CONTENT_UNAVAILABLE', message: 'Public store content is temporarily unavailable.',
    }), requestId, 503);
  }
}
