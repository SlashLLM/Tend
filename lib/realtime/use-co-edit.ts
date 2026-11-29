'use client';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';

export type CoEditor = { id: string; name: string };

/**
 * Live co-editing of a plan (PRD M3 "Co-edit and confirm" on one screen). A private Realtime channel
 * per plan: presence shows who else has it open, and `notify()` after a save makes the other screens
 * refresh from the server. Access is limited by RLS on realtime.messages (migration 0012). If Realtime
 * is unavailable, editing still works — it just isn't live.
 */
export function useCoEdit(planId: string, me: CoEditor | null, onChanged?: () => void) {
  const router = useRouter();
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const [others, setOthers] = useState<CoEditor[]>([]);
  const channel = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!me) return;
    const supabase = createClient();
    let live = true;
    let ch: RealtimeChannel | null = null;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) await supabase.realtime.setAuth(data.session.access_token);
      if (!live) return;
      ch = supabase.channel(`idp:${planId}`, { config: { private: true, presence: { key: me.id } } });
      ch.on('presence', { event: 'sync' }, () => {
        const state = ch!.presenceState<{ name: string }>();
        setOthers(Object.entries(state).filter(([id]) => id !== me.id).map(([id, metas]) => ({ id, name: metas[0]?.name ?? '' })));
      })
        .on('broadcast', { event: 'changed' }, () => (changed.current ? changed.current() : router.refresh()))
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') await ch!.track({ name: me.name });
        });
      channel.current = ch;
    })();
    return () => {
      live = false;
      channel.current = null;
      if (ch) void supabase.removeChannel(ch);
    };
  }, [planId, me, router]);

  /** Tell the others to refresh (after a successful save). */
  const notify = () => {
    void channel.current?.send({ type: 'broadcast', event: 'changed', payload: {} });
  };
  return { others, notify };
}
