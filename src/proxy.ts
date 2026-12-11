import { NextResponse, type NextRequest } from 'next/server';

import { applyCors, preflightResponse } from '@/lib/cors';

/** Central CORS handling for every existing API route, including error responses. */
export function proxy(request: NextRequest) {
  if (request.method === 'OPTIONS') return preflightResponse(request);
  return applyCors(request, NextResponse.next());
}

export const config = { matcher: '/api/:path*' };
