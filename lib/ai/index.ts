import 'server-only';
import { vertexLocation } from './availability';
import { createGateway, type AiRunRecord, type Gateway } from './gateway';
import { createVertex, PROVIDER_NAME } from './provider';

let cached: Gateway | null = null;

/**
 * Production gateway: Gemini on Google Vertex AI, in GOOGLE_VERTEX_LOCATION (Singapore by default).
 * The region is recorded on every ai_run row.
 */
export function getGateway(logRun?: (r: AiRunRecord) => Promise<void> | void): Gateway {
  if (cached && !logRun) return cached;
  const vertex = createVertex();
  const gw = createGateway({
    resolveModel: (id) => vertex(id),
    logRun,
    provider: PROVIDER_NAME,
    region: vertexLocation(),
  });
  if (!logRun) cached = gw;
  return gw;
}
