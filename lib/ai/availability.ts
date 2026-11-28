/**
 * AI mode. "ai" when Google Vertex AI is configured (a project plus service-account credentials);
 * otherwise "offline": every AI step uses a deterministic, rule-based fallback so the whole product
 * works end to end without credentials. Offline output is clearly labelled in the UI.
 *
 * Kept free of the SDK import so any module can ask "is AI on?" cheaply.
 */
export type AiMode = 'ai' | 'offline';
type Env = Record<string, string | undefined>;

/** Vertex AI region. Singapore by default, so prompts and audio are processed in-country (PRD Q4). */
export const DEFAULT_VERTEX_LOCATION = 'asia-southeast1';

export function vertexLocation(env: Env = process.env): string {
  return env.GOOGLE_VERTEX_LOCATION || DEFAULT_VERTEX_LOCATION;
}

/** A project, and either an inline service account (hosting) or a key file path (local). */
export function vertexConfigured(env: Env = process.env): boolean {
  const inline = !!(env.GOOGLE_CLIENT_EMAIL && env.GOOGLE_PRIVATE_KEY);
  return !!env.GOOGLE_VERTEX_PROJECT && (inline || !!env.GOOGLE_APPLICATION_CREDENTIALS);
}

export function aiMode(env: Env = process.env): AiMode {
  if (env.AI_FORCE_OFFLINE === '1') return 'offline';
  return vertexConfigured(env) ? 'ai' : 'offline';
}
