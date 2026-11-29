/**
 * Adaptive needs analysis (PRD M2 "Adaptive questions: skips questions when answers already agree").
 *
 * Per area the order is: first scenario → self-rating → further scenarios → confidence. When the
 * self-rating matches the level chosen in the first scenario, the picture is already clear and the
 * area's remaining (unanswered) scenarios are skipped — up to 8 of 32 questions, which helps keep it
 * under 15 minutes. Answers already given are never thrown away, and changing an answer recomputes
 * the flow (a disagreement brings the skipped scenarios back).
 */
import type { Question } from './content';
import type { Answers } from './score';

const answered = (q: Question, a: Answers) => (q.type === 'confidence' ? a[q.id]?.confidence : a[q.id]?.level) != null;

export function lnaFlow(questions: Question[], answers: Answers): Question[] {
  const order: string[] = [];
  for (const q of questions) if (!order.includes(q.subdomain)) order.push(q.subdomain);
  return order.flatMap((sd) => {
    const scen = questions.filter((q) => q.subdomain === sd && q.type === 'scenario');
    const self = questions.filter((q) => q.subdomain === sd && q.type === 'self');
    const conf = questions.filter((q) => q.subdomain === sd && q.type === 'confidence');
    const [first, ...rest] = scen;
    const agree = !!first && !!self[0] && answered(first, answers) && answered(self[0], answers) && answers[first.id]?.level === answers[self[0].id]?.level;
    const more = agree ? rest.filter((q) => answered(q, answers)) : rest;
    return [...(first ? [first] : []), ...self, ...more, ...conf];
  });
}

export function isFlowComplete(questions: Question[], answers: Answers): boolean {
  return lnaFlow(questions, answers).every((q) => answered(q, answers));
}

export function firstOpenIndex(flow: Question[], answers: Answers): number {
  const i = flow.findIndex((q) => !answered(q, answers));
  return i === -1 ? flow.length - 1 : i;
}
