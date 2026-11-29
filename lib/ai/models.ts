/**
 * Which model runs which task, and what it costs.
 *
 * Gemini 3.1 Flash-Lite on Vertex AI for everything: the cheapest current Gemini text model that still
 * handles structured JSON, tagging and coaching well. To move one task to a stronger model (e.g. if
 * the golden set fails), change one line here or set AI_MODEL_<TASK> in the environment, e.g.
 * AI_MODEL_FEEDBACK_WRITE=gemini-3.5-flash. Not every model is offered in every region — check that
 * a model id is available in GOOGLE_VERTEX_LOCATION (pnpm ai:smoke does this).
 */
export const TASKS = [
  'segment', 'tag', 'tone', 'feedback.write', 'cards', 'coach', 'coach.guard', 'digest', 'agenda', 'lna.snapshot', 'help', 'catalogue.tag',
] as const;
export type Task = (typeof TASKS)[number];

export const DEFAULT_MODEL = 'gemini-3.1-flash-lite';

export const MODEL_MAP: Record<Task, string> = {
  segment: DEFAULT_MODEL,
  tag: DEFAULT_MODEL,
  tone: DEFAULT_MODEL,
  'feedback.write': DEFAULT_MODEL, // fallback if the quality gate fails: 'gemini-3.5-flash'
  cards: DEFAULT_MODEL,
  coach: DEFAULT_MODEL,
  'coach.guard': DEFAULT_MODEL,
  digest: DEFAULT_MODEL,
  agenda: DEFAULT_MODEL,
  'lna.snapshot': DEFAULT_MODEL,
  help: DEFAULT_MODEL,
  'catalogue.tag': DEFAULT_MODEL,
};

/**
 * US$ per 1M text tokens, standard tier. Third-party reported list prices, Nov 2026 — verify on
 * Google Cloud's Vertex AI pricing page before budgeting. Cached input assumed at 10% of input.
 */
export const PRICES: Record<string, { input: number; cachedInput: number; output: number }> = {
  'gemini-3.1-flash-lite': { input: 0.25, cachedInput: 0.025, output: 1.5 },
  'gemini-3.5-flash-lite': { input: 0.3, cachedInput: 0.03, output: 2.5 },
};

export function envKeyFor(task: Task) {
  return `AI_MODEL_${task.replace(/\W/g, '_').toUpperCase()}`;
}

export function modelFor(task: Task, env: Record<string, string | undefined> = process.env): string {
  return env[envKeyFor(task)] || env.AI_MODEL || MODEL_MAP[task];
}

export type Usage = { inputTokens?: number; cachedInputTokens?: number; outputTokens?: number };

export function costUsd(model: string, u: Usage): number | null {
  const p = PRICES[model];
  if (!p) return null;
  const cached = u.cachedInputTokens ?? 0;
  const uncached = Math.max(0, (u.inputTokens ?? 0) - cached);
  return (uncached * p.input + cached * p.cachedInput + (u.outputTokens ?? 0) * p.output) / 1_000_000;
}
