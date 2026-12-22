import { createPostmanCollection } from '@/lib/postman-collection';

export const dynamic = 'force-static';

export function GET() {
  return Response.json(createPostmanCollection(), {
    headers: { 'content-disposition': 'attachment; filename="pixel-store.postman_collection.json"' },
  });
}
