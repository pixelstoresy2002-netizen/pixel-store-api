/** Managed uploads are reserved under an identity derived from the ledger ID. */
export function isOwnedManagedMedia(media: { id: string; publicId: string; url: string | null }): boolean {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  if (!cloudName || !media.url || media.publicId !== `pixel-store/prelaunch/${media.id}`) return false;
  try {
    const url = new URL(media.url);
    const prefix = `/${cloudName}/image/upload/`;
    const asset = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length).replace(/^v\d+\//u, '') : '';
    return url.protocol === 'https:' && url.hostname === 'res.cloudinary.com' && !url.port && !url.username && !url.password && !url.search && !url.hash && ['png', 'jpg', 'jpeg', 'webp'].some((ext) => asset === `${media.publicId}.${ext}`);
  } catch { return false; }
}
