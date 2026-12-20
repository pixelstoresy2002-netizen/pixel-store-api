/** Disabled by default. Production must opt in only after compatible customer
 * and Admin frontends are deployed. */
export function isVariantPublicReleaseEnabled() {
  return process.env.PIXEL_STORE_VARIANT_PUBLICATION === 'enabled';
}
