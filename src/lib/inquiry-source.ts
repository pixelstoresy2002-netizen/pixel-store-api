import { isIP } from 'node:net';

// Enabled only after the operator verifies that Vercel is the trusted ingress.
// Do not use x-forwarded-for or trust request headers in local/non-Vercel runs.
export function inquiryTrustedSource(request: Request | undefined, env: Record<string, string | undefined> = process.env): { kind: 'disabled' } | { kind: 'invalid' } | { kind: 'valid'; address: string } {
  if (env.PIXEL_STORE_TRUST_VERCEL_IP !== 'enabled') return { kind: 'disabled' };
  if (env.VERCEL !== '1' || !request) return { kind: 'invalid' };
  const value = request.headers.get('x-vercel-forwarded-for')?.trim() ?? '';
  const version = isIP(value);
  if (!version) return { kind: 'invalid' };
  try {
    // URL normalizes equivalent IPv6 spellings so they share one bucket.
    const canonical = version === 6 ? new URL(`http://[${value}]/`).hostname.slice(1, -1) : value;
    return { kind: 'valid', address: canonical };
  } catch { return { kind: 'invalid' }; }
}
