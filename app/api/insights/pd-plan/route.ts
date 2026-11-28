import { NextResponse } from 'next/server';
import { loadCentrePdPlan } from '@/lib/data/pd-plan';
import { pdPlanCsv } from '@/lib/pd-plan';
import { createClient } from '@/lib/supabase/server';
import { apiUser } from '@/lib/auth/api';

export const dynamic = 'force-dynamic';

/** Centre PD plan as CSV, for budgeting and booking cohort places (PRD M6). Centre leaders only. */
export async function GET() {
  const supabase = await createClient();
  const auth = await apiUser(supabase);
  if ('response' in auth) return auth.response;
  const { user } = auth;
  const { data: m } = await supabase.from('membership').select('centre_id').eq('user_id', user.id).eq('role', 'leader').not('centre_id', 'is', null).limit(1).maybeSingle();
  if (!m?.centre_id) return NextResponse.json({ error: 'centre leaders only' }, { status: 403 });
  const { courses } = await loadCentrePdPlan(supabase, m.centre_id);
  return new NextResponse(pdPlanCsv(courses), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="centre-pd-plan-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
