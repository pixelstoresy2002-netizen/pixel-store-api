import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import dotenv from 'dotenv';
import pg from 'pg';
import { verifyManifest } from './owner-admin-session.mjs';
import { runOwnerAcceptance } from './owner-final-acceptance-core.mjs';

const ADMIN = 'https://admin.pixelstoreonline.com', API = 'https://api.pixelstoreonline.com';
const TARGET = { project: 'billowing-salad-56258743', branch: 'br-fancy-glitter-bbmo607e', endpoint: 'ep-ancient-wave-bbbzve00', database: 'neondb' };
const RELEASE = 'edc2b33f3c6a5fc1aba0eabfcf91429aacb9a005';
const sha = (data) => createHash('sha256').update(data).digest('hex');
const must = (condition, message) => { if (!condition) throw new Error(message); };

async function verifyBackup(path) {
  must(process.env.LOCALAPPDATA && path, 'A recent private backup receipt is required.');
  const folder = await realpath(resolve(process.env.LOCALAPPDATA, 'PixelStore/private-backups')), receiptPath = await realpath(resolve(path));
  must(dirname(receiptPath).toLowerCase() === folder.toLowerCase() && basename(receiptPath).endsWith('.dump.receipt.json'), 'Invalid backup receipt location.');
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8')), archive = await realpath(receipt.archive), details = await stat(archive), age = Date.now() - Date.parse(receipt.createdAt);
  must(dirname(archive).toLowerCase() === folder.toLowerCase() && `${archive}.receipt.json`.toLowerCase() === receiptPath.toLowerCase() && Number.isFinite(age) && age >= 0 && age <= 30 * 60 * 1000 && Math.abs(details.mtimeMs - Date.parse(receipt.createdAt)) <= 10 * 60 * 1000 && Object.entries(TARGET).every(([key, value]) => receipt.target?.[key] === value) && receipt.archiveList === 'passed' && sha(await readFile(archive)) === receipt.sha256, 'Backup target, age or digest mismatch.');
  const list = spawnSync(resolve(process.env.LOCALAPPDATA, 'PixelStore/postgresql18/pgsql/bin/pg_restore.exe'), ['--list', archive], { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
  must(list.status === 0 && list.stdout.includes('Archive created at'), 'Backup archive listing failed.');
  return receipt.sha256;
}

async function verifyDatabase(upload, image) {
  const env = dotenv.parse(await readFile('.env')), url = new URL(env.DATABASE_URL_UNPOOLED);
  must(url.hostname.split('.')[0] === TARGET.endpoint && !url.hostname.includes('-pooler') && decodeURIComponent(url.pathname.slice(1)) === TARGET.database, 'Database URL target mismatch.');
  const db = new pg.Client({ connectionString: env.DATABASE_URL_UNPOOLED }); await db.connect();
  try {
    await db.query('BEGIN READ ONLY');
    const { rows: [row] } = await db.query(`SELECT current_database() AS database, current_setting('neon.project_id',true) AS project, current_setting('neon.branch_id',true) AS branch, current_setting('neon.endpoint_id',true) AS endpoint, (SELECT count(*)::int FROM "CustomerRequest" WHERE "customerPhone" IN ('+999000000001','+999000000002')) AS synthetic, (SELECT count(*)::int FROM "InquiryAttemptGuard" WHERE "expiresAt" < timezone('UTC',clock_timestamp())-interval '1 day') AS cleanup_candidates`);
    must(Object.entries(TARGET).every(([key, value]) => row[key] === value) && row.synthetic === 0 && row.cleanup_candidates === 0, 'Database identity, synthetic baseline or guard cleanup preflight failed.');
    const media = await db.query('SELECT id, "publicId", sha256, "mimeType", "sizeBytes", status, url FROM "ManagedMedia" WHERE id=$1', [upload.idempotencyKey]);
    const asset = media.rows[0];
    must(media.rows.length === 1 && asset.publicId === upload.cloudPublicId && asset.sha256 === upload.sha256 && asset.mimeType === upload.mimeType && asset.sizeBytes === image.length && asset.status === 'READY' && typeof asset.url === 'string' && asset.url.startsWith('https://res.cloudinary.com/eg8a5nuc/image/upload/'), 'Approved media is not READY or differs.');
    const migrations = ['20261114000000_init_pixel_store', '20261122000000_remove_legacy_account_issuer', '20261214000000_add_product_variants', '20261214010000_add_product_attributes', '20261214020000_simplify_product_entry', '20261214030000_add_customer_request_variant_snapshots', '20261224000000_add_managed_media', '20261224010000_add_inquiry_attempt_guard'];
    const history = await db.query('SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY migration_name');
    must(history.rows.length === migrations.length, 'Migration history mismatch.');
    for (const [index, name] of migrations.entries()) { const record = history.rows[index]; must(record.migration_name === name && record.finished_at && !record.rolled_back_at && record.checksum === sha(await readFile(`prisma/migrations/${name}/migration.sql`)), 'Migration history mismatch.'); }
    await db.query('COMMIT');
  } finally { await db.end(); }
}

async function publicGet(path) { const response = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(20000), redirect: 'error' }); return { status: response.status, body: await response.json() }; }
async function verifyPublic() {
  const [version, content, simple, variant] = await Promise.all(['/api/version', '/api/content', '/api/products/redragon-k617', '/api/products/pixel-prelaunch-demo-family-a'].map(publicGet));
  const item = variant.body?.data?.item, selected = item?.variantSelection?.items?.find((entry) => entry.id === '5c45e4ec-b1c2-403f-929d-beade6379021');
  must(version.status === 200 && version.body.commit === RELEASE && content.status === 200 && content.body?.data?.settings?.usdToSypRate === 12500 && simple.status === 200 && simple.body?.data?.item?.id === '31c0b080-0217-4c68-84b0-baa1dd153ff5' && simple.body.data.item.effectivePriceUsdCents === 3500 && variant.status === 200 && item?.id === '17fdcef9-9f6d-478d-b540-651fc797e63a' && item.variantSelection.enabled && selected?.priceUsdCents === 2000 && selected?.value === 'أ' && selected?.requestable, 'Public release, rate, product or variant preflight failed.');
}

async function main() {
  const options = process.argv.slice(2);
  must(options.length === 1 && options[0].startsWith('--backup-receipt='), 'Provide exactly one backup receipt.');
  const manifest = await verifyManifest(), backupSha256 = await verifyBackup(options[0].slice('--backup-receipt='.length));
  const source = manifest.sources.find((entry) => entry.id === 'abstract'), upload = manifest.uploads.find((entry) => entry.idempotencyKey === '354076c6-e986-466e-a92d-e1ced7a715e9');
  must(source && upload && upload.source === source.id && upload.sha256 === source.sha256, 'Media manifest mismatch.');
  const image = await readFile(source.localPath); must(sha(image) === upload.sha256, 'Media asset mismatch.');
  await verifyDatabase(upload, image); await verifyPublic();
  delete process.env.DEBUG; delete process.env.PWDEBUG;
  const requireTool = createRequire(join(process.env.LOCALAPPDATA, 'PixelStore/owner-playwright-tools/package.json'));
  const { firefox } = requireTool('playwright'), browser = await firefox.launch({ headless: false }), context = await browser.newContext({ acceptDownloads: false }), prompt = createInterface({ input: stdin, output: stdout });
  const receiptPath = resolve(process.env.LOCALAPPDATA, `PixelStore/owner-final-acceptance-${Date.now()}.json`);
  const receipt = { release: RELEASE, backupSha256, startedAt: new Date().toISOString(), events: [] };
  const emit = (event) => { receipt.events.push({ ...event, at: new Date().toISOString() }); writeFileSync(receiptPath, JSON.stringify(receipt, null, 2), { mode: 0o600 }); console.log(JSON.stringify(event)); };
  try {
    const page = await context.newPage(); await page.goto(ADMIN, { waitUntil: 'domcontentloaded', timeout: 45000 });
    console.log('سجّل الدخول في النافذة المعزولة بنفسك، ثم اضغط Enter. لن تُحفظ الجلسة.'); await prompt.question('');
    await verifyBackup(options[0].slice('--backup-receipt='.length)); await verifyDatabase(upload, image); await verifyPublic();
    const fromAdmin = async (operation) => { must(new URL(page.url()).origin === ADMIN, 'Admin browser origin changed.'); return operation(); };
    const getAdmin = (phone) => fromAdmin(() => page.evaluate(async ({ api, phone }) => {
      const params = new URLSearchParams({ q: phone, limit: '50' }), response = await fetch(`${api}/api/admin/customer-requests?${params}`, { credentials: 'include', cache: 'no-store' }), body = await response.json();
      const data = body?.data; return { status: response.status, total: data?.pagination?.total, items: (data?.items ?? []).filter((item) => item.customerPhone === phone).map(({ id, updatedAt, status, customerPhone, note, productId, usdPriceCentsSnapshot, usdRateSnapshot, sypPriceSnapshot, variant, adminNotes }) => ({ id, updatedAt, status, customerPhone, note, productId, usdPriceCentsSnapshot, usdRateSnapshot, sypPriceSnapshot, variant, adminNotes })) };
    }, { api: API, phone }));
    const patchAdmin = (body) => fromAdmin(() => page.evaluate(async ({ api, body }) => { const response = await fetch(`${api}/api/admin/customer-requests`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const json = await response.json(); const item = json?.data?.item; return { status: response.status, item: item && { id: item.id, status: item.status, adminNotes: item.adminNotes, productId: item.productId, usdPriceCentsSnapshot: item.usdPriceCentsSnapshot, usdRateSnapshot: item.usdRateSnapshot, sypPriceSnapshot: item.sypPriceSnapshot, variant: item.variant } }; }, { api: API, body }));
    const replayMedia = () => fromAdmin(async () => {
      await page.evaluate(() => { const input = document.createElement('input'); input.type = 'file'; input.id = 'pixel-store-owner-media-test'; input.hidden = true; document.body.append(input); });
      await page.locator('#pixel-store-owner-media-test').setInputFiles({ name: 'approved-illustration.png', mimeType: 'image/png', buffer: image });
      return page.evaluate(async ({ api, key }) => { const input = document.querySelector('#pixel-store-owner-media-test'), file = input?.files?.[0]; if (!file) return { status: 0 }; const form = new FormData(); form.set('file', file); const response = await fetch(`${api}/api/admin/media`, { method: 'POST', credentials: 'include', headers: { 'Idempotency-Key': key }, body: form }); const json = await response.json(); input.remove(); return { status: response.status, id: json?.data?.item?.id }; }, { api: API, key: upload.idempotencyKey });
    });
    let requestNumber = 0;
    const postPublic = async (body) => { const number = ++requestNumber; emit({ phase: 'inquiry-attempt-started', number }); const response = await fetch(`${API}/api/customer-interest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000), redirect: 'error' }); const json = await response.json(); const result = { status: response.status, code: json?.error?.code, data: json?.data }; emit({ phase: 'inquiry-attempt-finished', number, status: result.status, ...(result.code ? { code: result.code } : {}) }); return result; };
    const result = await runOwnerAcceptance({ getAdmin, patchAdmin, postPublic, replayMedia, emit });
    emit({ phase: 'completed', ...result }); console.log(`حُفظ ملخص منقح في ${receiptPath}`);
  } catch { emit({ phase: 'stopped', message: 'توقف التنفيذ؛ راجع السجلات الاصطناعية والميزانية قبل أي إعادة.' }); process.exitCode = 1; }
  finally { prompt.close(); await context.close(); await browser.close(); }
}
main().catch(() => { console.error('توقف الفحص قبل التنفيذ؛ تحقق من النسخة والهدف والإصدار دون كشف أسرار.'); process.exitCode = 1; });
