/**
 * The one place Tend talks to Google Vertex AI (Gemini). Used by the app (lib/ai/index.ts, stt.ts)
 * and by scripts, so it has no `server-only` import — but it must never be imported by client code.
 *
 * Credentials, in order of preference:
 *   - GOOGLE_CLIENT_EMAIL + GOOGLE_PRIVATE_KEY: a service account's two fields, set as secrets on the
 *     host (no key file on disk). `\n` in the key is accepted, as hosts often store it on one line.
 *   - GOOGLE_APPLICATION_CREDENTIALS: path to a service-account JSON file (local development).
 * The service account needs the "Vertex AI User" role on GOOGLE_VERTEX_PROJECT.
 */
import { createGoogleVertex, type GoogleVertexProvider } from '@ai-sdk/google-vertex';
import { vertexConfigured, vertexLocation } from './availability';

type Env = Record<string, string | undefined>;

export const PROVIDER_NAME = 'google-vertex';

export function createVertex(env: Env = process.env): GoogleVertexProvider {
  if (!vertexConfigured(env)) {
    throw new Error('Google Vertex AI is not configured (GOOGLE_VERTEX_PROJECT and service-account credentials) — AI features are unavailable');
  }
  const inline =
    env.GOOGLE_CLIENT_EMAIL && env.GOOGLE_PRIVATE_KEY
      ? { client_email: env.GOOGLE_CLIENT_EMAIL, private_key: env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n') }
      : undefined;
  return createGoogleVertex({
    project: env.GOOGLE_VERTEX_PROJECT,
    location: vertexLocation(env),
    // Without inline credentials, google-auth-library reads GOOGLE_APPLICATION_CREDENTIALS itself.
    googleAuthOptions: inline ? { credentials: inline } : undefined,
  });
}
