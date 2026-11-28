import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { loadPlans } from '@/lib/data/growth';
import { createClient } from '@/lib/supabase/server';
import { routing } from '@/i18n/routing';
import { apiUser } from '@/lib/auth/api';

export const dynamic = 'force-dynamic';

/**
 * The current draft plan for an educator, as the plan editor shows it. Live co-editing re-reads the
 * draft here after each save (its own or a co-editor's) instead of re-rendering the whole page.
 * What the caller may see is decided by RLS, exactly as on the page.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ educatorId: string }> }) {
  const { educatorId } = await params;
  if (!z.string().uuid().safeParse(educatorId).success) return NextResponse.json({ error: 'bad id' }, { status: 400 });
  const asked = req.nextUrl.searchParams.get('locale') ?? routing.defaultLocale;
  const locale = (routing.locales as readonly string[]).includes(asked) ? asked : routing.defaultLocale;
  const supabase = await createClient();
  const auth = await apiUser(supabase);
  if ('response' in auth) return auth.response;
  const { draft } = await loadPlans(supabase, educatorId, locale);
  return NextResponse.json({ draft }, { headers: { 'Cache-Control': 'private, no-store' } });
}
