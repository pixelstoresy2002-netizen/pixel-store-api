import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

// This first-stage runner performs authenticated reads only. It intentionally
// contains no production mutation or inquiry-submission path.
const expectedHash = 'b34cb35851486cf5e5c63796175a038b4be0c00b093dcd176342526846f144df';
const adminOrigin = 'https://admin.pixelstoreonline.com';
const apiOrigin = 'https://api.pixelstoreonline.com';

export async function verifyManifest() {
  const bytes = await readFile(resolve('data/prelaunch-live-acceptance-proposal.json'));
  if (createHash('sha256').update(bytes).digest('hex') !== expectedHash) throw new Error('Manifest hash mismatch.');
  const manifest = JSON.parse(bytes.toString('utf8'));
  for (const source of manifest.sources) {
    const contents = await readFile(resolve(source.localPath));
    if (createHash('sha256').update(contents).digest('hex') !== source.sha256) throw new Error('Asset hash mismatch.');
  }
  return manifest;
}

export async function readAdminStatus(page) {
  if (new URL(page.url()).origin !== adminOrigin) return { kind: 'wrong-origin' };
  try {
    const status = await page.evaluate(async ({ api }) => {
      // The browser supplies the genuine Origin and its in-memory session.
      const response = await fetch(`${api}/api/admin/products?limit=1`, { method: 'GET', credentials: 'include', cache: 'no-store' });
      return response.status;
    }, { api: apiOrigin });
    return { kind: status === 200 ? 'authenticated' : 'denied', status };
  } catch { return { kind: 'unavailable' }; }
}

async function main() {
  await verifyManifest();
  if (!process.env.LOCALAPPDATA) throw new Error('Playwright tools are not configured.');
  // Avoid debug logs or optional tracing that might expose authentication data.
  delete process.env.DEBUG; delete process.env.PWDEBUG;
  const requireTool = createRequire(join(process.env.LOCALAPPDATA, 'PixelStore', 'owner-playwright-tools', 'package.json'));
  const { firefox } = requireTool('playwright');
  const browser = await firefox.launch({ headless: false });
  const context = await browser.newContext({ acceptDownloads: false });
  const prompt = createInterface({ input: stdin, output: stdout });
  try {
    const page = await context.newPage();
    await page.goto(adminOrigin, { waitUntil: 'domcontentloaded', timeout: 45000 });
    console.log('تم فتح جلسة متصفح معزولة. سجّل الدخول بنفسك في النافذة، ثم عد إلى الطرفية.');
    await prompt.question('اضغط Enter للتحقق من صلاحية القراءة فقط: ');
    const result = await readAdminStatus(page);
    if (result.kind !== 'authenticated') { console.log(`لم ينجح التحقق من Admin: ${result.kind}${result.status ? ` (${result.status})` : ''}`); process.exitCode = 1; return; }
    console.log('تم التحقق من قراءة Admin المصادق عليها. لم يُنفذ هذا البرنامج أي تعديل أو رفع.');
    console.log('اتبع docs/PRELAUNCH_OWNER_ACCEPTANCE.md بنفسك؛ أوقف أي خطوة غير مدعومة في الواجهة.');
    await prompt.question('اضغط Enter لإغلاق الجلسة المعزولة بعد الانتهاء: ');
  } finally { prompt.close(); await context.close(); await browser.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('scripts/owner-admin-session.mjs')) {
  main().catch(() => { console.error('توقف البرنامج قبل إكمال التحقق؛ لم تُطبع تفاصيل الجلسة.'); process.exitCode = 1; });
}
