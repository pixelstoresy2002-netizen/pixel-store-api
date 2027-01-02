import 'server-only';
import { createHmac } from 'node:crypto';

import { submitCustomerInterestCore, type CustomerInterestInput, type CustomerInterestResult } from './customer-interest-core.ts';
import { inquiryTrustedSource } from './inquiry-source.ts';

export { customerInterestFailure, customerInterestInputSchema, type CustomerInterestInput, type CustomerInterestResult } from './customer-interest-core.ts';

export async function submitCustomerInterest(input: CustomerInterestInput, request?: Request): Promise<CustomerInterestResult> {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.trim().length < 32) return { status: 'error' };
  const source = inquiryTrustedSource(request);
  if (source.kind === 'invalid') return { status: 'error' };
  const { prisma } = await import('@/lib/prisma');
  return submitCustomerInterestCore(input, {
    transaction: (callback, options) => prisma.$transaction((tx) => callback({
      product: { findFirst: async (args) => {
        // Serialize physical variant removal with in-flight snapshot creation.
        // RepeatableRead retries if a concurrent update changes this row.
        if (input.variantId) await tx.$queryRaw`SELECT id FROM "ProductVariant" WHERE id = ${input.variantId}::uuid FOR KEY SHARE`;
        return tx.product.findFirst(args);
      } }, siteSettings: tx.siteSettings, customerRequest: tx.customerRequest, offer: tx.offer,
      inquiryGuard: { claim: async (phone) => {
        if (source.kind === 'valid') {
          const sourceKey = createHmac('sha256', secret).update(`pixel-store:inquiry:source:v1:${source.address}`).digest('hex');
          const sourceRows = await tx.$queryRaw<Array<{ attempts: number }>>`
            INSERT INTO "InquiryAttemptGuard" ("keyHash", "attempts", "expiresAt")
            VALUES (${sourceKey}, 1, timezone('UTC', clock_timestamp()) + interval '1 minute')
            ON CONFLICT ("keyHash") DO UPDATE SET
              "attempts" = CASE WHEN "InquiryAttemptGuard"."expiresAt" <= timezone('UTC', clock_timestamp()) THEN 1 ELSE LEAST("InquiryAttemptGuard"."attempts" + 1, 11) END,
              "expiresAt" = CASE WHEN "InquiryAttemptGuard"."expiresAt" <= timezone('UTC', clock_timestamp()) THEN timezone('UTC', clock_timestamp()) + interval '1 minute' ELSE "InquiryAttemptGuard"."expiresAt" END
            RETURNING "attempts"`;
          if (!sourceRows[0]) throw new Error('Inquiry source guard did not return a row.');
          if (sourceRows[0].attempts > 10) return 'limited';
        }
        const key = createHmac('sha256', secret).update(`pixel-store:inquiry:v1:${phone}`).digest('hex');
        // Row contention under RepeatableRead forces a serialization retry before stale snapshots can be used.
        const rows = await tx.$queryRaw<Array<{ attempts: number }>>`
          INSERT INTO "InquiryAttemptGuard" ("keyHash", "attempts", "expiresAt")
          VALUES (${key}, 1, timezone('UTC', clock_timestamp()) + interval '15 minutes')
          ON CONFLICT ("keyHash") DO UPDATE SET
            "attempts" = CASE WHEN "InquiryAttemptGuard"."expiresAt" <= timezone('UTC', clock_timestamp()) THEN 1 ELSE LEAST("InquiryAttemptGuard"."attempts" + 1, 11) END,
            "expiresAt" = CASE WHEN "InquiryAttemptGuard"."expiresAt" <= timezone('UTC', clock_timestamp()) THEN timezone('UTC', clock_timestamp()) + interval '15 minutes' ELSE "InquiryAttemptGuard"."expiresAt" END
          RETURNING "attempts"`;
        if (!rows[0]) throw new Error('Inquiry guard did not return a row.');
        // Bounded opportunistic retention: expired guards older than one day only; never deletes inquiries.
        await tx.$executeRaw`
          DELETE FROM "InquiryAttemptGuard" WHERE "keyHash" IN (
            SELECT "keyHash" FROM "InquiryAttemptGuard"
            WHERE "expiresAt" < timezone('UTC', clock_timestamp()) - interval '1 day' AND "keyHash" <> ${key}
            ORDER BY "expiresAt" LIMIT 20 FOR UPDATE SKIP LOCKED
          )`;
        return rows[0].attempts <= 10 ? 'allowed' : 'limited';
      } },
    }), options),
  });
}
