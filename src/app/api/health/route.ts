export const dynamic = 'force-dynamic';

/** Non-sensitive liveness endpoint. It intentionally performs no database work. */
export function GET() {
  return Response.json({ status: 'ok' });
}
