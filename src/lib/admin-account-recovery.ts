import { isAllowlistedAdminEmail } from './admin-allowlist.ts';

export type RecoverableAdminUser = {
  id: string;
  accounts: Array<{ providerId: string }>;
};

export type AdminRecoveryResult =
  | { status: 'RECOVERED' }
  | { status: 'USER_NOT_FOUND' }
  | { status: 'CREDENTIAL_ALREADY_EXISTS' }
  | { status: 'CONCURRENT_RECOVERY' };

type AdminRecoveryDependencies = {
  findUserByEmail(email: string): Promise<RecoverableAdminUser | null>;
  hashPassword(password: string): Promise<string>;
  linkCredentialAccount(input: {
    userId: string;
    providerId: 'credential';
    accountId: string;
    password: string;
  }): Promise<unknown>;
};

function isUniqueConstraintError(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

/** Adds only a missing credential account; never creates, deletes, or resets a user. */
export async function recoverIncompleteAdminAccount(
  email: string,
  password: string,
  dependencies: AdminRecoveryDependencies,
): Promise<AdminRecoveryResult> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!isAllowlistedAdminEmail(normalizedEmail)) {
    throw new Error('This email is not in ADMIN_EMAILS.');
  }

  const user = await dependencies.findUserByEmail(normalizedEmail);
  if (!user) return { status: 'USER_NOT_FOUND' };
  if (user.accounts.some((account) => account.providerId === 'credential')) {
    return { status: 'CREDENTIAL_ALREADY_EXISTS' };
  }

  const passwordHash = await dependencies.hashPassword(password);
  try {
    await dependencies.linkCredentialAccount({
      userId: user.id,
      providerId: 'credential',
      accountId: user.id,
      password: passwordHash,
    });
    return { status: 'RECOVERED' };
  } catch (error) {
    if (isUniqueConstraintError(error)) return { status: 'CONCURRENT_RECOVERY' };
    throw error;
  }
}
