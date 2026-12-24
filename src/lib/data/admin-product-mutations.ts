import 'server-only';

import { prisma } from '@/lib/prisma';
import type { AdminProductCreateInput, AdminProductUpdateInput } from '../admin-product-contract';
import { createAdminProductCore, updateAdminProductMetadataCore, type AdminProductCreateResult, type AdminProductTransactionClient, type AdminProductTransactionRunner, type AdminProductUpdateResult } from './admin-product-mutation-core';

export type { AdminProductCreateResult, AdminProductTransactionClient, AdminProductTransactionRunner, AdminProductUpdateResult } from './admin-product-mutation-core';

const prismaRunner: AdminProductTransactionRunner = {
  transaction: (callback) => prisma.$transaction((tx) => callback(tx as unknown as AdminProductTransactionClient), { isolationLevel: 'Serializable' }),
};

export async function createAdminProduct(input: AdminProductCreateInput, runner = prismaRunner): Promise<AdminProductCreateResult> {
  return createAdminProductCore(input, runner);
}

export async function updateAdminProductMetadata(input: AdminProductUpdateInput, runner = prismaRunner): Promise<AdminProductUpdateResult> {
  return updateAdminProductMetadataCore(input, runner);
}
