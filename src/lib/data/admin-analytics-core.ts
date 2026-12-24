export const requestStatuses = ['NEW', 'CONTACTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
type RequestStatus = typeof requestStatuses[number];

export type AdminAnalyticsReader = {
  product: { count(args?: unknown): Promise<number> };
  customerRequest: { count(args?: unknown): Promise<number>; groupBy(args: unknown): Promise<Array<{ status: RequestStatus; _count: { _all: number } }>> };
  offer: { count(args?: unknown): Promise<number> };
  storeService: { count(args?: unknown): Promise<number> };
};

/** Run inside one read-only snapshot; no customer records leave this boundary. */
export async function readAdminAnalytics(db: AdminAnalyticsReader, now: Date) {
  const productTotal = await db.product.count();
  const productActive = await db.product.count({ where: { isActive: true } });
  const requestTotal = await db.customerRequest.count();
  const groups = await db.customerRequest.groupBy({ by: ['status'], _count: { _all: true } });
  const requestStatusesCount = Object.fromEntries(requestStatuses.map((status) => [status, groups.find((group) => group.status === status)?._count._all ?? 0]));
  const activeOffers = await db.offer.count({ where: { isEnabled: true, startsAt: { lte: now }, endsAt: { gt: now } } });
  const activeServices = await db.storeService.count({ where: { isActive: true } });
  return { products: { total: productTotal, active: productActive }, customerRequests: { total: requestTotal, byStatus: requestStatusesCount }, offers: { active: activeOffers }, services: { active: activeServices }, asOf: now.toISOString() };
}
