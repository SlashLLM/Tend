import { describe, expect, it } from 'vitest';
import { audioType, cleanTranscript } from './audio';
import { aiMode, vertexConfigured, vertexLocation } from './availability';

const bytes = (...xs: (number | string)[]) => new Uint8Array(xs.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])));

describe('speech-to-text helpers', () => {
  it('recognises the audio containers browsers and phones record', () => {
    expect(audioType(bytes(0x1a, 0x45, 0xdf, 0xa3, 0, 0))).toBe('audio/webm');
    expect(audioType(bytes('OggS', 0))).toBe('audio/ogg');
    expect(audioType(bytes('RIFF', 0, 0, 0, 0, 'WAVE'))).toBe('audio/wav');
    expect(audioType(bytes(0, 0, 0, 0x20, 'ftypM4A '))).toBe('audio/mp4');
    expect(audioType(bytes('ID3', 4))).toBe('audio/mpeg');
    expect(audioType(bytes(0xff, 0xfb, 0x90))).toBe('audio/mpeg');
    expect(audioType(bytes(1, 2, 3, 4))).toBe('audio/webm'); // unknown → the browser default
  });

  it('cleans the model reply into a transcript, or null when there was no speech', () => {
    expect(cleanTranscript('  “She asked why the bear hid.”  ')).toBe('She asked why the bear hid.');
    expect(cleanTranscript("'cause the bear was scared")).toBe("'cause the bear was scared");
    expect(cleanTranscript('NO_SPEECH')).toBeNull();
    expect(cleanTranscript('')).toBeNull();
    expect(cleanTranscript(undefined)).toBeNull();
  });
});

describe('Vertex AI availability', () => {
  const sa = { GOOGLE_VERTEX_PROJECT: 'p', GOOGLE_CLIENT_EMAIL: 'svc@p.iam.gserviceaccount.com', GOOGLE_PRIVATE_KEY: 'k' };

  it('needs a project and credentials (inline service account or key file)', () => {
    expect(vertexConfigured({})).toBe(false);
    expect(vertexConfigured({ GOOGLE_VERTEX_PROJECT: 'p' })).toBe(false);
    expect(vertexConfigured(sa)).toBe(true);
    expect(vertexConfigured({ GOOGLE_VERTEX_PROJECT: 'p', GOOGLE_APPLICATION_CREDENTIALS: '/k.json' })).toBe(true);
    expect(vertexConfigured({ GOOGLE_CLIENT_EMAIL: 'x', GOOGLE_PRIVATE_KEY: 'k' })).toBe(false);
  });

  it('runs in Singapore unless told otherwise, and AI_FORCE_OFFLINE wins', () => {
    expect(vertexLocation({})).toBe('asia-southeast1');
    expect(vertexLocation({ GOOGLE_VERTEX_LOCATION: 'us-central1' })).toBe('us-central1');
    expect(aiMode(sa)).toBe('ai');
    expect(aiMode({ ...sa, AI_FORCE_OFFLINE: '1' })).toBe('offline');
    expect(aiMode({})).toBe('offline');
  });
});
