import { NextResponse, type NextRequest } from 'next/server';
import { cronAuthorised } from '@/lib/cron-auth';
import { purgeExpiredMedia, type MediaItem } from '@/lib/retention';
import { createAdminClient } from '@/lib/supabase/admin';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

/** Daily Vercel cron (see vercel.json): delete raw capture media past its retention date (PRD §11). */
export async function GET(req: NextRequest) {
  if (!cronAuthorised(req)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  const admin = createAdminClient();
  try {
    const result = await purgeExpiredMedia({
      listWithMedia: async () => {
        const out: MediaItem[] = [];
        // Page through everything that still has a file (small per run: media is deleted daily).
        for (let from = 0; ; from += 1000) {
          const { data, error } = await admin
            .from('capture_item')
            .select('id, storage_path, observation:observation_id!inner(id, org_id, educator_id, status, approved_at, capture_ended_at, created_at, centre:centre_id(delete_media_on_approval))')
            .not('storage_path', 'is', null)
            .order('id')
            .range(from, from + 999);
          if (error) throw new Error(error.message);
          out.push(...((data ?? []) as unknown as MediaItem[]));
          if ((data ?? []).length < 1000) return out;
        }
      },
      removeFiles: async (paths) => {
        const { error } = await admin.storage.from('capture').remove(paths);
        if (error) throw new Error(error.message);
        return paths; // a path already missing from the bucket is just as gone
      },
      clearPaths: async (ids) => {
        for (let i = 0; i < ids.length; i += 500) {
          const { error } = await admin.from('capture_item').update({ storage_path: null }).in('id', ids.slice(i, i + 500));
          if (error) throw new Error(error.message);
        }
      },
      audit: async (rows) => {
        const { error } = await admin.from('audit_log').insert(rows.map((r) => ({ ...r, actor_id: null, action: 'media_deleted', entity: 'observation' })));
        if (error) throw new Error(error.message);
      },
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
