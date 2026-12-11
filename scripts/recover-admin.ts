import 'dotenv/config';

import { betterAuth } from 'better-auth';

import { recoverIncompleteAdminAccount } from '../src/lib/admin-account-recovery';
import { isAllowlistedAdminEmail } from '../src/lib/admin-allowlist';
import { createSharedAuthOptions } from '../src/lib/auth-options';
import { prisma } from '../src/lib/prisma';

function prompt(label: string, hidden = false): Promise<string> {
  if (!process.stdin.isTTY) {
    return Promise.reject(new Error('Run this command in an interactive terminal.'));
  }

  process.stdout.write(label);
  process.stdin.setEncoding('utf8');
  process.stdin.setRawMode(true);
  process.stdin.resume();

  return new Promise((resolve, reject) => {
    let value = '';
    const finish = () => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
      resolve(value);
    };
    const cancel = () => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
      reject(new Error('Recovery cancelled.'));
    };
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === '\u0003') return cancel();
        if (character === '\r' || character === '\n') return finish();
        if (character === '\u007f' || character === '\b') {
          value = value.slice(0, -1);
          if (!hidden) process.stdout.write('\b \b');
          continue;
        }
        value += character;
        if (!hidden) process.stdout.write(character);
      }
    };
    process.stdin.on('data', onData);
  });
}

async function main() {
  const email = (await prompt('Administrator email to recover: ')).trim().toLowerCase();
  if (!isAllowlistedAdminEmail(email)) throw new Error('This email is not in ADMIN_EMAILS.');

  const confirmation = (await prompt('Type RECOVER to add the missing credential account: ')).trim();
  if (confirmation !== 'RECOVER') throw new Error('Recovery cancelled.');

  const password = await prompt('New password for the missing credential account (hidden): ', true);
  if (password.length < 10 || password.length > 128) {
    throw new Error('Password must be 10 to 128 characters.');
  }

  const recoveryAuth = betterAuth(createSharedAuthOptions(prisma));
  const context = await recoveryAuth.$context;
  const result = await recoverIncompleteAdminAccount(email, password, {
    findUserByEmail: (candidateEmail) =>
      prisma.user.findUnique({
        where: { email: candidateEmail },
        select: {
          id: true,
          accounts: { where: { providerId: 'credential' }, select: { providerId: true } },
        },
      }),
    hashPassword: (candidatePassword) => context.password.hash(candidatePassword),
    linkCredentialAccount: (account) => context.internalAdapter.linkAccount(account),
  });

  switch (result.status) {
    case 'RECOVERED':
      console.log('Administrator credential account recovered.');
      return;
    case 'USER_NOT_FOUND':
      console.log('No existing administrator user was found. No changes were made.');
      return;
    case 'CREDENTIAL_ALREADY_EXISTS':
      console.log('A credential account already exists. No changes were made.');
      return;
    case 'CONCURRENT_RECOVERY':
      console.log('A credential account was created by another recovery attempt. No changes were made.');
      return;
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Recovery failed.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
