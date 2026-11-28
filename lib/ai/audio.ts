/** Pure helpers for speech-to-text (lib/ai/stt.ts), kept separate so they can be unit-tested. */

export const NO_SPEECH = 'NO_SPEECH';

/** The model's reply as a transcript: trimmed, unquoted, and null when it heard no speech. */
export function cleanTranscript(text: string | undefined): string | null {
  const t = (text ?? '').trim().replace(/^["“`]+|["”`]+$/g, '').trim();
  if (!t || t.toUpperCase().includes(NO_SPEECH)) return null;
  return t;
}

/** Audio container from the first bytes (browsers record WebM/Opus; Safari records MP4). */
export function audioType(b: Uint8Array): string {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
  if (ascii(0, 4) === 'OggS') return 'audio/ogg';
  if (ascii(0, 4) === 'RIFF') return 'audio/wav';
  if (ascii(4, 8) === 'ftyp') return 'audio/mp4';
  if (ascii(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return 'audio/webm';
}
