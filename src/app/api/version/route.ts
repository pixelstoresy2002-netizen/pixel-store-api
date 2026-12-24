import { buildIdentity } from '@/lib/build-identity';

// Next renders this route during the build, so each deployment reports its own
// provider-supplied Git identity rather than consulting a moving branch.
export const dynamic = 'force-static';
export function GET() {
  return Response.json(buildIdentity(process.env.VERCEL_GIT_COMMIT_SHA));
}
