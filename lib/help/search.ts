/**
 * Help search over the user guide: BM25-style ranking of guide sections for a question, filtered to
 * the reader's role. Pure, so it is unit-tested; the assistant answers only from what this returns.
 */
import { stem, tokenize } from '../pipeline/retrieve';
import { GUIDE, type GuideSection, type Role } from './guide';

const terms = (s: string) => tokenize(s).map(stem);

export function searchGuide(question: string, role: Role, limit = 3, guide: GuideSection[] = GUIDE): GuideSection[] {
  const pool = guide.filter((g) => role === 'all' || g.roles.includes('all') || g.roles.includes(role));
  const q = [...new Set(terms(question))];
  if (!q.length) return [];
  const docs = pool.map((g) => ({ g, t: terms(`${g.title} ${g.title} ${g.body}`) }));
  const avg = docs.reduce((s, d) => s + d.t.length, 0) / Math.max(1, docs.length);
  const df = new Map(q.map((w) => [w, docs.filter((d) => d.t.includes(w)).length]));
  const k1 = 1.2;
  const b = 0.75;
  return docs
    .map(({ g, t }) => {
      let score = 0;
      for (const w of q) {
        const f = t.filter((x) => x === w).length;
        if (!f) continue;
        const idf = Math.log(1 + (docs.length - df.get(w)! + 0.5) / (df.get(w)! + 0.5));
        score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * t.length) / avg)));
      }
      return { g, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b2) => b2.score - a.score || a.g.id.localeCompare(b2.g.id))
    .slice(0, limit)
    .map((x) => x.g);
}
