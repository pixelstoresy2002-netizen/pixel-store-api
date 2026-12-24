import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const dynamic = 'force-static';

/** Public, build-time copy of the customer handoff; contains no runtime secrets. */
export function GET() {
  return new Response(readFileSync(join(process.cwd(), 'docs', 'HANDOFF_CUSTOMER_MVP.md'), 'utf8'), { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
}
