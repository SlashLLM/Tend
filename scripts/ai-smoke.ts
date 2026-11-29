/**
 * Live check of the Vertex AI setup: the configured Gemini model answers in the configured region,
 * returns schema-valid JSON, and transcribes a short synthetic speech clip.
 *
 * Run (credentials from .env.local): pnpm ai:smoke
 * Needs GOOGLE_VERTEX_PROJECT and service-account credentials (see .env.example). Uses no real data.
 */
import fs from 'node:fs';
import { generateText } from 'ai';
import { z } from 'zod';
import { vertexConfigured, vertexLocation } from '../lib/ai/availability';
import { createGateway, type AiRunRecord } from '../lib/ai/gateway';
import { modelFor } from '../lib/ai/models';
import { createVertex, PROVIDER_NAME } from '../lib/ai/provider';

async function main() {
  if (!vertexConfigured()) {
    console.error('Vertex AI is not configured (GOOGLE_VERTEX_PROJECT + credentials) — skipping live smoke test.');
    process.exit(2);
  }
  const vertex = createVertex();
  const runs: AiRunRecord[] = [];
  const gw = createGateway({ resolveModel: (id) => vertex(id), logRun: (r) => void runs.push(r), provider: PROVIDER_NAME, region: vertexLocation() });
  console.log(`Region ${vertexLocation()} · model ${modelFor('tag')}`);

  const schema = z.object({
    tags: z.array(z.object({ indicator: z.enum(['3.3.4', '3.3.5', '1.1.2']), level: z.number().int().min(1).max(3), valence: z.enum(['glow', 'grow']), confidence: z.number().min(0).max(1), reason: z.string() })).max(3),
  });
  const { object } = await gw.runObject({
    task: 'tag',
    schema,
    promptVersion: 'smoke@1',
    system: 'You tag preschool classroom evidence to teaching indicators. Use ONLY indicators from the shortlist. Return JSON.',
    prompt: 'Shortlist: 3.3.4 Extending Thinking Through Questioning; 3.3.5 Providing Support to Deepen Thinking; 1.1.2 Facilitating Responsive Interactions.\nEvidence: "Teacher asked: why do you think the bear hid? and waited about 4 seconds; Child A answered."',
  });
  console.log(JSON.stringify(object, null, 2));
  console.table(runs.map((r) => ({ model: r.model, region: r.region, ok: r.ok, in: r.input_tokens, out: r.output_tokens, usd: r.cost_usd, ms: r.latency_ms })));

  // Speech-to-text the way lib/ai/stt.ts does it (that module is server-only, so inline here).
  const clip = new URL('../e2e/fixtures/speech.wav', import.meta.url);
  if (fs.existsSync(clip)) {
    const sttModel = process.env.AI_STT_MODEL ?? 'gemini-3.1-flash-lite';
    const t = Date.now();
    const res = await generateText({
      model: vertex(sttModel),
      temperature: 0,
      system: 'Transcribe the audio exactly as spoken. Reply with the transcript only.',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Transcribe this audio.' }, { type: 'file', data: fs.readFileSync(clip), mediaType: 'audio/wav' }] }],
    });
    console.log(`Speech-to-text (${sttModel}, ${Date.now() - t} ms): "${res.text.trim()}"`);
  }
}

main().catch((e) => {
  console.error('SMOKE FAILED:', e);
  console.error('If the model is not found, it may not be offered in this region: set AI_MODEL (and AI_STT_MODEL) to one that is, or check GOOGLE_VERTEX_LOCATION.');
  process.exit(1);
});
