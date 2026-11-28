import { NextResponse } from 'next/server';
import { collectPersonalData } from '@/lib/data-export';
import { createClient } from '@/lib/supabase/server';
import { apiUser } from '@/lib/auth/api';

export const dynamic = 'force-dynamic';

/** "Download my data" (PDPA access). Recorded as a completed export request and in the access log. */
export async function GET() {
  const supabase = await createClient();
  const auth = await apiUser(supabase);
  if ('response' in auth) return auth.response;
  const { user } = auth;
  const { data: me } = await supabase.from('app_user').select('org_id').eq('id', user.id).single();
  if (!me) return NextResponse.json({ error: 'no profile' }, { status: 404 });

  const body = await collectPersonalData(supabase, user.id);
  await supabase.from('data_request').insert({ org_id: me.org_id, user_id: user.id, kind: 'export', status: 'done' });
  await supabase.rpc('log_access', { p_subject: user.id, p_entity: 'app_user', p_entity_id: user.id, p_action: 'export' });

  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="tend-my-data-${day}.json"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
