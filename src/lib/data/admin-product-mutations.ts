import 'server-only';

import { prisma } from '@/lib/prisma';
import type { AdminProductCreateInput, AdminProductUpdateInput } from '../admin-product-contract';
import { createAdminProductCore, updateAdminProductMetadataCore, type AdminProductCreateResult, type AdminProductTransactionRunner, type AdminProductUpdateResult } from './admin-product-mutation-core';
import type { AdminProductRecord } from './admin-product-contract';

export type { AdminProductCreateResult, AdminProductTransactionRunner, AdminProductUpdateResult } from './admin-product-mutation-core';
export type AdminProductTransactionClient = {
  category: { findUnique(args: unknown): Promise<{ id: string; isActive?: boolean } | null> };
  brand: { findUnique(args: unknown): Promise<{ id: string; isActive?: boolean } | null> };
  product: {
    create(args: unknown): Promise<AdminProductRecord>;
    findUnique(args: unknown): Promise<({ id: string; updatedAt: Date } | AdminProductRecord) | null>;
    updateMany(args: unknown): Promise<{ count: number }>;
  };
};

const prismaRunner: AdminProductTransactionRunner = {
  transaction: (callback) => prisma.$transaction((tx) => callback(tx as unknown as AdminProductTransactionClient)),
};

export async function createAdminProduct(input: AdminProductCreateInput, runner = prismaRunner): Promise<AdminProductCreateResult> {
  return createAdminProductCore(input, runner);
}

export async function updateAdminProductMetadata(input: AdminProductUpdateInput, runner = prismaRunner): Promise<AdminProductUpdateResult> {
  return updateAdminProductMetadataCore(input, runner);
}
