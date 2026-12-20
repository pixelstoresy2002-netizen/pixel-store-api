#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

import { parse } from 'dotenv';

const root = fileURLToPath(new URL('../', import.meta.url));
const rehearsalFile = fileURLToPath(new URL('../.env.migration-rehearsal', import.meta.url));
const normalEnvFile = fileURLToPath(new URL('../.env', import.meta.url));
const prismaCli = fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url));
const commands = {
  status: ['migrate', 'status'],
  deploy: ['migrate', 'deploy'],
  diff: ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code'],
};

function stop(reason) {
  console.error(`Migration rehearsal stopped: ${reason}`);
  process.exit(1);
}

function readConfig(path) {
  return existsSync(path) ? parse(readFileSync(path)) : null;
}

function postgresUrl(value, key) {
  if (!value?.trim()) stop(`${key} is missing from .env.migration-rehearsal.`);
  try {
    const url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname.endsWith('.neon.tech') ||
        !url.username || !url.password || !url.pathname || url.pathname === '/') {
      stop(`${key} must be a complete Neon PostgreSQL URL.`);
    }
    return url;
  } catch {
    stop(`${key} is not a valid URL.`);
  }
}

function directHost(hostname) {
  return hostname.toLowerCase().replace('-pooler.', '.');
}

const action = process.argv[2] ?? 'preflight';
if (process.argv.length > 3 || (action !== 'preflight' && !Object.hasOwn(commands, action))) {
  stop('Use one of: preflight, status, deploy, diff.');
}

const rehearsal = readConfig(rehearsalFile);
if (!rehearsal) stop('.env.migration-rehearsal is missing. No Prisma command was started.');
const branchId = rehearsal.NEON_REHEARSAL_BRANCH_ID?.trim();
const expectedHost = rehearsal.NEON_REHEARSAL_DIRECT_HOST?.trim().toLowerCase();
if (!branchId || !expectedHost || !/^[a-z0-9.-]+$/u.test(expectedHost)) {
  stop('Neon branch ID or direct endpoint host is missing from .env.migration-rehearsal.');
}

const pooled = postgresUrl(rehearsal.DATABASE_URL, 'DATABASE_URL');
const direct = postgresUrl(rehearsal.DATABASE_URL_UNPOOLED, 'DATABASE_URL_UNPOOLED');
if (direct.hostname.includes('-pooler.') || !pooled.hostname.includes('-pooler.') ||
    directHost(pooled.hostname) !== direct.hostname || direct.hostname !== expectedHost ||
    pooled.pathname !== direct.pathname || pooled.username !== direct.username) {
  stop('The pooled and direct URLs do not identify the same confirmed Neon endpoint and database.');
}

for (const config of [readConfig(normalEnvFile), process.env]) {
  for (const key of ['DATABASE_URL', 'DATABASE_URL_UNPOOLED']) {
    const existing = config?.[key];
    if (!existing) continue;
    try {
      if (directHost(new URL(existing).hostname) === expectedHost) {
        stop('The rehearsal endpoint matches an existing .env or process database endpoint.');
      }
    } catch {
      // A malformed existing URL cannot identify the rehearsal endpoint.
    }
  }
}

if (action === 'preflight') {
  console.log('Rehearsal file passed local checks. No database connection was made.');
  console.log('Verify the branch ID and endpoint in Neon before any status, diff, or deploy command.');
  process.exit(0);
}

if (!process.stdin.isTTY) stop('Interactive Neon branch verification is required.');
const prompt = createInterface({ input: process.stdin, output: process.stdout });
try {
  const enteredBranch = (await prompt.question('From the Neon console, enter the isolated branch ID: ')).trim();
  const enteredHost = (await prompt.question('From the Neon console, enter its direct endpoint host: ')).trim().toLowerCase();
  const isolation = (await prompt.question('After confirming this branch is non-production and has the required baseline, type ISOLATED: ')).trim();
  if (enteredBranch !== branchId || enteredHost !== expectedHost || isolation !== 'ISOLATED') {
    stop('Manual branch verification did not match. No Prisma command was started.');
  }
  if (action === 'deploy') {
    const approval = (await prompt.question(`To authorize writes to this isolated branch, type APPLY ${branchId}: `)).trim();
    if (approval !== `APPLY ${branchId}`) stop('Migration write authorization was not given.');
  }
} finally {
  prompt.close();
}

if (!existsSync(prismaCli)) stop('Local Prisma CLI is missing. Run npm ci first.');
const childEnv = {
  ...process.env,
  DATABASE_URL: rehearsal.DATABASE_URL,
  DATABASE_URL_UNPOOLED: rehearsal.DATABASE_URL_UNPOOLED,
};
for (const key of Object.keys(childEnv)) {
  if (key.toUpperCase().startsWith('DOTENV_CONFIG_') || key.toUpperCase() === 'DOTENV_KEY') delete childEnv[key];
}
childEnv.DOTENV_CONFIG_PATH = rehearsalFile;
const child = spawn(process.execPath, [prismaCli, ...commands[action]], {
  cwd: root,
  stdio: 'inherit',
  shell: false,
  env: childEnv,
});
child.on('error', () => stop('The local Prisma CLI could not be started.'));
child.on('exit', (code) => { process.exitCode = code ?? 1; });
