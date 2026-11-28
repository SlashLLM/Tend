'use client';
import { Loader2, Mic, Square } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type State = { kind: 'idle' } | { kind: 'recording'; startedAt: number } | { kind: 'transcribing' };

/**
 * Speak instead of typing (PRD M5 voice input, M4.16 voice reflection; Mdm Lee's "voice input").
 * One tap to start, one to stop (or it stops itself at `maxSeconds`); the words land in the text
 * field for the person to check before sending. Audio is sent once for transcription, never stored.
 */
export function VoiceInput({ onText, maxSeconds, disabled, className }: { onText: (text: string) => void; maxSeconds: number; disabled?: boolean; className?: string }) {
  const t = useTranslations('voice');
  const locale = useLocale();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [now, setNow] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Release the microphone if the component goes away mid-recording.
  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
    stream.current?.getTracks().forEach((tr) => tr.stop());
  }, []);

  async function start() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
      const r = new MediaRecorder(s, mime ? { mimeType: mime } : undefined);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => void finish(new Blob(parts, { type: parts[0]?.type || mime || 'audio/webm' }));
      r.start();
      rec.current = r;
      stream.current = s;
      const startedAt = Date.now();
      setNow(startedAt);
      setState({ kind: 'recording', startedAt });
      timer.current = setInterval(() => {
        const n = Date.now();
        setNow(n);
        if (n - startedAt >= maxSeconds * 1000) stop();
      }, 250);
      navigator.vibrate?.(20);
    } catch {
      toast.error(t('micUnavailable'));
    }
  }

  function stop() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    if (rec.current?.state === 'recording') rec.current.stop();
    stream.current?.getTracks().forEach((tr) => tr.stop());
    stream.current = null;
    setState({ kind: 'transcribing' });
  }

  async function finish(audio: Blob) {
    rec.current = null;
    try {
      if (audio.size === 0) throw new Error('empty');
      const fd = new FormData();
      fd.set('audio', audio, 'voice.webm');
      fd.set('locale', locale);
      const res = await fetch('/api/stt', { method: 'POST', body: fd });
      const body = (await res.json().catch(() => ({}))) as { text?: string };
      if (!res.ok) throw new Error(`stt ${res.status}`);
      if (body.text?.trim()) onText(body.text.trim());
      else toast.info(t('heardNothing'));
    } catch {
      toast.error(t('failed'));
    } finally {
      setState({ kind: 'idle' });
    }
  }

  const recording = state.kind === 'recording';
  const secs = recording ? Math.min(maxSeconds, Math.floor((now - state.startedAt) / 1000)) : 0;
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Button
        type="button"
        variant={recording ? 'destructive' : 'outline'}
        className={cn('min-h-11 shrink-0', recording && 'tend-pulse')}
        disabled={disabled || state.kind === 'transcribing'}
        aria-pressed={recording}
        aria-label={recording ? t('stop') : t('start', { s: maxSeconds })}
        onClick={() => (recording ? stop() : void start())}
      >
        {state.kind === 'transcribing' ? <Loader2 className="animate-spin" aria-hidden /> : recording ? <Square className="fill-current" aria-hidden /> : <Mic aria-hidden />}
        <span className="hidden sm:inline">{state.kind === 'transcribing' ? t('transcribing') : recording ? t('stopShort') : t('speak')}</span>
      </Button>
      <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
        {recording ? t('recording', { s: secs, max: maxSeconds }) : state.kind === 'transcribing' ? t('transcribing') : ''}
      </span>
    </div>
  );
}
