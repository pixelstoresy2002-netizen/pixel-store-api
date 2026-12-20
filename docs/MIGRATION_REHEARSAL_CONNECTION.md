# Isolated Neon migration connection

The repository's `.env` may point to production. Never run a bare Prisma
`migrate` command for rehearsal. `prisma.config.ts` imports `dotenv/config` and
uses `DATABASE_URL_UNPOOLED`; without an explicit process value, it reads the
root `.env` file.

## Owner setup

1. Create a distinct non-production Neon branch with the two historical
   migrations and representative product and customer-request data. Confirm
   its isolation and authorize the rehearsal. Do not use an empty database as
   a substitute for the production-compatible baseline.
2. In the Neon console, record the **branch ID** and its **direct endpoint
   hostname**. Verify that neither identifies the production branch.
3. Create `.env.migration-rehearsal` in the repository root using a secure
   editor. It must contain these four keys, with values from that same branch:

   ```dotenv
   DATABASE_URL=<isolated pooled URL>
   DATABASE_URL_UNPOOLED=<isolated direct URL>
   NEON_REHEARSAL_BRANCH_ID=<branch ID from Neon console>
   NEON_REHEARSAL_DIRECT_HOST=<direct endpoint hostname from Neon console>
   ```

   Keep the real values out of chat, command arguments, and Git. The existing
   `.gitignore` rule `.env*` ignores this file. Do not alter the root `.env`.

## Local preflight and later rehearsal

Run `node scripts/migration-rehearsal.mjs preflight` first. It checks for the
file, required keys, URL shape, matching pooled/direct endpoint and database,
and a different endpoint from the root `.env` and current process environment.
It makes no database connection. A missing or invalid file stops immediately.

After owner authorization, use only the launcher for the database steps:

```powershell
node scripts/migration-rehearsal.mjs status
node scripts/migration-rehearsal.mjs deploy
node scripts/migration-rehearsal.mjs status
node scripts/migration-rehearsal.mjs diff
```

Before each database command, the launcher requires an interactive entry of
the branch ID and direct endpoint host from the Neon console and confirmation
that the branch is isolated and has the required baseline. `deploy` requires
an additional exact write-authorization phrase. The launcher allows only
Prisma `migrate status`, `migrate deploy`, and the post-migration schema diff.
It sets both connection URLs only in the Prisma child process and forces
`dotenv/config` to use the rehearsal file; it does not change `.env` or
persistent environment variables. It never prints the URLs.

The hostname and branch-ID checks do not independently prove the remote
branch's identity. The operator must verify the mapping and isolation in the
Neon console before entering the confirmation. Stop on unexpected migration
history, drift, or failed migrations; do not use reset, `db push`, or seed.
