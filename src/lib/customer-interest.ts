import 'server-only';

import { submitCustomerInterestCore, type CustomerInterestInput, type CustomerInterestResult } from './customer-interest-core.ts';

export { customerInterestFailure, customerInterestInputSchema, type CustomerInterestInput, type CustomerInterestResult } from './customer-interest-core.ts';

export async function submitCustomerInterest(input: CustomerInterestInput): Promise<CustomerInterestResult> {
  const { prisma } = await import('@/lib/prisma');
  return submitCustomerInterestCore(input, {
    transaction: (callback, options) => prisma.$transaction((tx) => callback(tx), options),
  });
}
