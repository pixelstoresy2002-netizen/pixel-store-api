import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { adminProductCreateSchema } from '../src/lib/admin-product-contract.ts';

const identity = z.object({ slug: z.string().regex(/^demo-[a-z0-9]+(?:-[a-z0-9]+)*$/) }).passthrough();
const manifestSchema = z.object({
  kind: z.literal('synthetic-test-only'), description: z.string().min(1),
  categories: z.array(identity).min(1), brands: z.array(identity).min(1), tags: z.array(identity),
  products: z.array(adminProductCreateSchema).min(1), productReferenceIds: z.string().min(1),
  media: z.array(z.never()), plannedCoverage: z.array(z.string()), coverageStatus: z.string().min(1),
}).strict();

export function validateManifest(value) {
  const parsed = manifestSchema.parse(value);
  for (const group of ['categories', 'brands', 'tags', 'products']) {
    const slugs = parsed[group].map((item) => item.slug);
    if (new Set(slugs).size !== slugs.length) throw new Error(`Duplicate ${group} slug`);
    if (slugs.some((slug) => !slug.startsWith('demo-'))) throw new Error('Only demo slugs are permitted');
  }
  return { kind: parsed.kind, categories: parsed.categories.length, brands: parsed.brands.length, tags: parsed.tags.length, products: parsed.products.length, media: parsed.media.length, plannedCoverage: parsed.plannedCoverage, databaseWrites: 0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.slice(2).some((arg) => arg !== '--dry-run')) throw new Error('Only --dry-run is supported; no database connection or writes are implemented.');
  const manifest = JSON.parse(await readFile(new URL('../data/mvp-demo-manifest.json', import.meta.url), 'utf8').then((data) => data.replace(/^\uFEFF/, '')));
  console.log(JSON.stringify(validateManifest(manifest), null, 2));
}
