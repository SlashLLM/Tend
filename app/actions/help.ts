'use server';
import { z } from 'zod';
import { serverGateway } from '@/lib/ai/server';
import { primaryArea } from '@/lib/auth/roles';
import { getSession } from '@/lib/auth/session';
import { searchGuide } from '@/lib/help/search';
import { LOCALE_META, toLocale } from '@/i18n/routing';

export type HelpAnswer = { answer: string | null; sections: { id: string; title: string; body: string; link?: string }[] };

/**
 * Help assistant (PRD M1): answers ONLY from the user guide. Offline, it returns the best-matching
 * guide sections; with an AI key it also writes a short answer grounded in those sections, in the
 * reader's language. Nothing is stored.
 */
export async function askHelp(question: string, locale: string): Promise<HelpAnswer> {
  const q = z.string().trim().min(2).max(300).parse(question);
  const session = await getSession();
  if (!session) throw new Error('Not signed in');
  const area = primaryArea(session.memberships) ?? 'educator';
  const sections = searchGuide(q, area === 'leader' ? 'leader' : area, 3);
  if (!sections.length) return { answer: null, sections: [] };
  const gw = serverGateway();
  if (!gw) return { answer: null, sections };
  try {
    const { object } = await gw.runObject({
      task: 'help',
      promptVersion: 'help-v1',
      schema: z.object({ answer: z.string().max(900), covered: z.boolean() }),
      ctx: { orgId: session.profile.org_id },
      system: `You are Tend's help assistant. Answer ONLY from the guide sections given. If they do not answer the question, set covered=false and say briefly that the guide does not cover it. At most 90 words, plain words, in ${LOCALE_META[toLocale(locale)].aiLanguage}. Never invent features, names or numbers.`,
      prompt: `QUESTION: ${q}\n\nGUIDE SECTIONS:\n${sections.map((s) => `[${s.id}] ${s.title}: ${s.body}`).join('\n')}`,
    });
    return { answer: object.answer, sections };
  } catch {
    return { answer: null, sections };
  }
}
