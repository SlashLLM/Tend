import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { speechToText, sttFake, voiceInputEnabled } from '@/lib/ai/stt';
import { createClient } from '@/lib/supabase/server';
import { LOCALES } from '@/i18n/routing';
import { apiUser } from '@/lib/auth/api';

/** ~60 s of Opus speech is well under 1 MB; anything much bigger is not a voice note. */
const MAX_BYTES = 3 * 1024 * 1024;

/**
 * Voice input for typed fields (PRD M5 "AI coach chat: text or voice", M4.16 "30-second
 * reflection"). Signed-in users only. The audio is transcribed and discarded — never stored; the
 * text comes back to the person to check before they send it.
 */
export async function POST(req: NextRequest) {
  if (!voiceInputEnabled()) return NextResponse.json({ error: 'voice input is not available' }, { status: 503 });
  const supabase = await createClient();
  const auth = await apiUser(supabase);
  if ('response' in auth) return auth.response;
  const { user } = auth;

  const form = await req.formData().catch(() => null);
  const file = form?.get('audio');
  if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: 'audio required' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'recording too long' }, { status: 413 });
  if (file.type && !/^(audio|video)\/(webm|ogg|mp4|mpeg|wav|x-m4a|aac)/.test(file.type)) return NextResponse.json({ error: 'unsupported audio' }, { status: 415 });
  const locale = z.enum(LOCALES).catch('en').parse(form?.get('locale'));

  if (sttFake()) return NextResponse.json({ text: 'I tried more open questions today and the children talked more.' });
  try {
    const text = await speechToText(new Uint8Array(await file.arrayBuffer()), { pass: 'live', language: locale, signal: AbortSignal.timeout(20_000) });
    return NextResponse.json({ text: text ?? '' });
  } catch (e) {
    console.error('stt: transcription failed:', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'transcription failed' }, { status: 502 });
  }
}
