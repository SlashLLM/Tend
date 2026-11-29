import { NextResponse, type NextRequest } from 'next/server';
import { serverGateway } from '@/lib/ai/server';
import { syncCatalogue } from '@/lib/catalogue/sync';
import { createAdminClient } from '@/lib/supabase/admin';
import { cronAuthorised } from '@/lib/cron-auth';

// Downloads ~16 MB of open data and asks the AI to tag new courses: give it room.
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

/** Monthly Vercel cron (see vercel.json): refresh the programmes catalogue from SkillsFuture open data. */
export async function GET(req: NextRequest) {
  if (!cronAuthorised(req)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  try {
    const result = await syncCatalogue({ admin: createAdminClient(), gateway: serverGateway(), trigger: 'cron' });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
