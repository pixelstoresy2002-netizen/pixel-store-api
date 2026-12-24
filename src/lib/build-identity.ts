/** Only disclose a full Git commit reported by the build provider. */
export function buildIdentity(value: string | undefined) {
  const sha = value?.trim() ?? '';
  return { commit: /^[0-9a-f]{40}$/iu.test(sha) ? sha.toLowerCase() : null, source: 'VERCEL_GIT_COMMIT_SHA' as const };
}
