import type { AdminSettingsUpdateInput } from '../admin-settings-contract.ts';

export type SettingsRecord = {
  id: string; storeNameAr: string; storeNameEn: string; storeDescriptionAr: string | null; storeDescriptionEn: string | null;
  usdToSypRate: number; phone: string | null; whatsapp: string | null; email: string | null; addressAr: string | null; addressEn: string | null;
  facebook: string | null; instagram: string | null; createdAt: Date; updatedAt: Date;
};
export type SettingsReader = { siteSettings: { findMany(args: unknown): Promise<SettingsRecord[]>; updateMany(args: unknown): Promise<{ count: number }> } };
export function mapSettings(value: SettingsRecord) { return { ...value, createdAt: value.createdAt.toISOString(), updatedAt: value.updatedAt.toISOString() }; }

export async function readSettings(db: SettingsReader) {
  const rows = await db.siteSettings.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 2 });
  if (rows.length > 1) return { kind: 'conflict' } as const;
  return rows[0] ? { kind: 'found', item: mapSettings(rows[0]) } as const : { kind: 'not-found' } as const;
}

export async function updateSettings(db: SettingsReader, input: AdminSettingsUpdateInput) {
  const rows = await db.siteSettings.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 2 });
  if (rows.length > 1) return { kind: 'conflict' } as const;
  if (!rows[0] || rows[0].id !== input.id) return { kind: 'not-found' } as const;
  if (rows[0].updatedAt.toISOString() !== input.expectedUpdatedAt) return { kind: 'conflict' } as const;
  const { id, expectedUpdatedAt, ...data } = input;
  void expectedUpdatedAt;
  const result = await db.siteSettings.updateMany({ where: { id, updatedAt: rows[0].updatedAt }, data });
  if (!result.count) return { kind: 'conflict' } as const;
  return readSettings(db);
}
