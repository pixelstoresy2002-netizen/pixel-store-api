export type BilingualAttributeText = { ar: string; en: string | null };

export function normalizeAttributeText(value: string) {
  return value.trim().replace(/\s+/gu, ' ');
}

export function normalizeAttributeIdentity(value: string) {
  return normalizeAttributeText(value).toLocaleLowerCase('en-US');
}

/** Arabic is required; clients fall back to it when English is unavailable. */
export function attributeText(ar: string, en: string | null | undefined): BilingualAttributeText {
  return { ar, en: en?.trim() || null };
}
