const MARKER = 'PRELAUNCH TEST - DO NOT CONTACT';
const PHONE_SIMPLE = '+999000000001', PHONE_VARIANT = '+999000000002';
const SIMPLE_PRODUCT = '31c0b080-0217-4c68-84b0-baa1dd153ff5';
const VARIANT_PRODUCT = '17fdcef9-9f6d-478d-b540-651fc797e63a';
const VARIANT = '5c45e4ec-b1c2-403f-929d-beade6379021';

function must(condition, message) { if (!condition) throw new Error(message); }
function snapshotMatches(item, expected) {
  return item && item.productId === expected.productId && item.usdPriceCentsSnapshot === expected.price && item.usdRateSnapshot === 12500 && item.sypPriceSnapshot === expected.syp && (expected.variant ? item.variant?.id === VARIANT && item.variant.axisName === 'خيار تجريبي' && item.variant.value === 'أ' : item.variant === null);
}

/** The caller supplies browser-origin operations; never expose responses containing customer data. */
export async function runOwnerAcceptance({ getAdmin, patchAdmin, postPublic, replayMedia, emit, now = () => Date.now() }) {
  let postCount = 0;
  const existing = await Promise.all([PHONE_VARIANT, PHONE_SIMPLE].map((phone) => getAdmin(phone)));
  must(existing.every((result) => result.status === 200 && result.items.length === 0 && result.total === 0), 'Admin access unavailable or synthetic records already exist.');
  emit({ phase: 'admin-read', status: 200 });
  const media = await replayMedia();
  must(media.status === 200 && media.id === '354076c6-e986-466e-a92d-e1ced7a715e9', 'Approved media replay was not confirmed; stop.');
  emit({ phase: 'admin-media-replay', status: media.status, newUpload: false });
  const post = async (payload) => { must(++postCount <= 13, 'Request budget exceeded.'); return postPublic(payload); };
  const input = (productId, customerPhone, variantId) => ({ productId, ...(variantId ? { variantId } : {}), customerName: 'اختبار تكامل - لا تتواصل', customerPhone, note: MARKER });
  // If the concurrency guard fails, at most two records can exist and the simple test is not started.
  const pair = await Promise.all([post(input(VARIANT_PRODUCT, PHONE_VARIANT, VARIANT)), post(input(VARIANT_PRODUCT, PHONE_VARIANT, VARIANT))]);
  const success = pair.filter((result) => result.status === 201 && result.data?.status === 'success' && result.data?.priceUsdCents === 2000 && result.data?.variantId === VARIANT);
  const duplicate = pair.filter((result) => result.status === 409 && result.code === 'DUPLICATE_REQUEST');
  must(success.length === 1 && duplicate.length === 1, 'Concurrent variant outcome was unexpected; stop and reconcile.');
  emit({ phase: 'variant-inquiry', statuses: pair.map((result) => result.status) });
  const variantRows = await getAdmin(PHONE_VARIANT);
  must(variantRows.status === 200 && variantRows.total === 1 && variantRows.items.length === 1 && variantRows.items[0].customerPhone === PHONE_VARIANT && variantRows.items[0].note === MARKER && snapshotMatches(variantRows.items[0], { productId: VARIANT_PRODUCT, price: 2000, syp: '250000', variant: true }), 'Variant snapshot mismatch; stop.');
  const simpleStarted = now();
  const first = await post(input(SIMPLE_PRODUCT, PHONE_SIMPLE));
  must(first.status === 201 && first.data?.status === 'success' && first.data?.priceUsdCents === 3500, 'Simple inquiry outcome was unexpected; stop and reconcile.');
  let duplicates = 0, limited = false;
  for (let index = 0; index < 10; index++) {
    // Stop well before the server's 45-second duplicate window can expire.
    if (now() - simpleStarted > 20000) break;
    const result = await post(input(SIMPLE_PRODUCT, PHONE_SIMPLE));
    if (result.status === 409 && result.code === 'DUPLICATE_REQUEST') { duplicates++; continue; }
    if (result.status === 429 && result.code === 'RATE_LIMITED' && duplicates === 9) { limited = true; break; }
    throw new Error('Simple duplicate or rate-limit outcome was unexpected; stop and reconcile.');
  }
  emit({ phase: 'simple-inquiry', status: 201, duplicates, rateLimited: limited, totalInquiryRequests: postCount });
  const simpleRows = await getAdmin(PHONE_SIMPLE);
  must(simpleRows.status === 200 && simpleRows.total === 1 && simpleRows.items.length === 1 && simpleRows.items[0].customerPhone === PHONE_SIMPLE && simpleRows.items[0].note === MARKER && snapshotMatches(simpleRows.items[0], { productId: SIMPLE_PRODUCT, price: 3500, syp: '437500', variant: false }), 'Simple snapshot mismatch; stop.');
  for (const [kind, row] of [['variant', variantRows.items[0]], ['simple', simpleRows.items[0]]]) {
    must(row.status === 'NEW' && typeof row.id === 'string' && typeof row.updatedAt === 'string', 'Synthetic record version or status changed; stop.');
    const result = await patchAdmin({ id: row.id, expectedUpdatedAt: row.updatedAt, status: 'CANCELLED', adminNotes: MARKER });
    const expected = kind === 'variant' ? { productId: VARIANT_PRODUCT, price: 2000, syp: '250000', variant: true } : { productId: SIMPLE_PRODUCT, price: 3500, syp: '437500', variant: false };
    must(result.status === 200 && result.item?.id === row.id && result.item.status === 'CANCELLED' && result.item.adminNotes === MARKER && snapshotMatches(result.item, expected), 'Admin update failed or changed snapshots; stop.');
    emit({ phase: `admin-cancel-${kind}`, status: 200, snapshotsPreserved: true });
  }
  return { created: 2, inquiryRequests: postCount, duplicates, rateLimited: limited, mediaReplay: true, adminUpdates: 2 };
}
