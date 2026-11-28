import 'server-only';
import { generateText, transcribe } from 'ai';
import { audioType, cleanTranscript, NO_SPEECH } from './audio';
import { vertexConfigured } from './availability';
import { createVertex } from './provider';

/**
 * Speech-to-text behind one function (PRD §8: provider-agnostic; the Singapore STT bake-off in pilot
 * week 1 swaps the engine here).
 *
 * Default: the audio clip goes to Gemini 3.1 Flash-Lite with a transcription instruction — the cheapest
 * option (audio input is billed per token, roughly US$0.001 a minute), same credentials and region
 * as the rest of the AI. Set AI_STT_MODEL / AI_STT_FINAL_MODEL to a dedicated transcriber such as
 * `gemini-3.5-transcribe` if the bake-off finds it more accurate; any id containing "transcribe"
 * uses Vertex's transcription API instead of a prompt.
 */
export const STT_MODELS = {
  live: () => process.env.AI_STT_MODEL ?? 'gemini-3.1-flash-lite',
  final: () => process.env.AI_STT_FINAL_MODEL ?? process.env.AI_STT_MODEL ?? 'gemini-3.1-flash-lite',
};

const LANGUAGE_NAMES: Record<string, string> = { en: 'English', zh: 'Mandarin Chinese', ms: 'Malay', ta: 'Tamil' };

const SYSTEM = [
  'You transcribe short audio clips recorded by preschool educators in Singapore.',
  'Write down exactly what is said, in the language it is spoken. Do not translate, summarise, correct or add anything.',
  'Singapore English, Singlish and code-switching are normal: keep the words as spoken.',
  `Reply with the transcript text only — no quotes, labels or timestamps. If there is no speech, reply with ${NO_SPEECH}.`,
].join(' ');

export async function speechToText(audio: Uint8Array, opts: { pass: keyof typeof STT_MODELS; prompt?: string; language?: string; signal?: AbortSignal }): Promise<string | null> {
  const vertex = createVertex();
  const modelId = STT_MODELS[opts.pass]();

  if (/transcribe/.test(modelId)) {
    const res = await transcribe({
      model: vertex.transcription(modelId),
      audio,
      abortSignal: opts.signal,
      providerOptions: opts.language ? { googleVertex: { languageCodes: [opts.language] } } : undefined,
    });
    return res.text?.trim() || null;
  }

  const hints = [
    opts.language && LANGUAGE_NAMES[opts.language] ? `The speaker is most likely speaking ${LANGUAGE_NAMES[opts.language]}.` : '',
    opts.prompt ? `Context that may help with spelling (do not include it in your reply): ${opts.prompt}` : '',
  ].filter(Boolean);
  const res = await generateText({
    model: vertex(modelId),
    system: SYSTEM,
    temperature: 0,
    abortSignal: opts.signal,
    maxRetries: 1,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: ['Transcribe this audio.', ...hints].join(' ') },
          { type: 'file', data: audio, mediaType: audioType(audio) },
        ],
      },
    ],
  });
  return cleanTranscript(res.text);
}

/**
 * Voice input (Coach messages, reflections) is offered when speech-to-text works: with Vertex AI
 * configured, or with STT_FAKE=1 in DEMO_MODE (end-to-end tests, synthetic data only — never honoured
 * otherwise).
 */
export function voiceInputEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return sttFake(env) || (env.AI_FORCE_OFFLINE !== '1' && vertexConfigured(env));
}

export function sttFake(env: Record<string, string | undefined> = process.env): boolean {
  return env.STT_FAKE === '1' && env.DEMO_MODE === '1';
}
