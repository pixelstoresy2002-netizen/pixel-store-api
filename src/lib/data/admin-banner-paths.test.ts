import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { adminBannerCreateSchema } from '../admin-banner-contract.ts';
const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const root = new URL('../../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__bannerPrisma;'), shortCircuit: true };
  if (specifier === '@/lib/admin-auth') return { url: virtual('export const getAdminAccess = () => globalThis.__bannerAccess();'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, root).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
const id='550e8400-e29b-41d4-a716-446655440000', mediaId='550e8400-e29b-41d4-a716-446655440001', now=new Date('2026-12-24T10:00:00.000Z');
const banner={ id, kind:'HERO', updatedAt:now }; let total=0; let ready=true; let authorization='APPROVED'; const writes: unknown[]=[];
const homepageBanner={ count:async()=>total, create:async(args:unknown)=>{writes.push(args);return banner;}, findUnique:async()=>banner, updateMany:async(args:unknown)=>{writes.push(args);return {count:1};}, findUniqueOrThrow:async()=>banner };
process.env.CLOUDINARY_CLOUD_NAME='demo';
const mediaPublicId=`pixel-store/prelaunch/${mediaId}`, mediaUrl=`https://res.cloudinary.com/demo/image/upload/v1/${mediaPublicId}.png`;
const managedMedia={findUnique:async()=>ready?{ id:mediaId, status:'READY', publicId:mediaPublicId, url:mediaUrl }:null};
Reflect.set(globalThis,'__bannerAccess',async()=>({authorization}));
Reflect.set(globalThis,'__bannerPrisma',{$transaction:async(fn:(tx:unknown)=>Promise<unknown>,opts:unknown)=>{assert.deepEqual(opts,{isolationLevel:'Serializable'});return fn({homepageBanner,managedMedia});}});
const { POST, PATCH } = await import('../../app/api/admin/banners/route.ts');
const body={kind:'HERO',titleAr:'تجربة',titleEn:'Demo',mediaId,destinationUrl:'/catalog'};
const req=(method:string,value:unknown,origin='https://admin.example.test')=>new Request('https://example.test',{method,headers:{origin,'content-type':'application/json'},body:JSON.stringify(value)});

test('banner validation rejects external or dangerous destinations',()=>{
  assert.equal(adminBannerCreateSchema.safeParse(body).success,true);
  for(const destinationUrl of ['https://evil.invalid','//evil.invalid','javascript:alert(1)','/unknown']) assert.equal(adminBannerCreateSchema.safeParse({...body,destinationUrl}).success,false);
});
test('banner writes enforce authorization, total group limit, READY media and stale conflicts',async()=>{
  const previous=process.env.ADMIN_ALLOWED_ORIGINS;
  try {
    process.env.ADMIN_ALLOWED_ORIGINS='https://admin.example.test'; writes.length=0; authorization='APPROVED';
    assert.equal((await POST(req('POST',body,'https://untrusted.invalid'))).status,403);
    authorization='ANONYMOUS'; assert.equal((await POST(req('POST',body))).status,401);
    authorization='APPROVED'; total=5; assert.equal((await POST(req('POST',body))).status,409);
    total=0; ready=false; assert.equal((await POST(req('POST',body))).status,400);
    ready=true; assert.equal((await POST(req('POST',body))).status,201);
    assert.equal((writes[0] as {data:{isActive:boolean;imagePublicId:string}}).data.isActive,false);
    assert.equal((writes[0] as {data:{imagePublicId:string}}).data.imagePublicId,mediaPublicId);
    assert.equal((await PATCH(req('PATCH',{id,expectedUpdatedAt:'2020-01-01T00:00:00.000Z',isActive:false}))).status,409);
    assert.equal(writes.length,1);
  } finally { if(previous===undefined) delete process.env.ADMIN_ALLOWED_ORIGINS; else process.env.ADMIN_ALLOWED_ORIGINS=previous; }
});
