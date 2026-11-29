import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { aiMode } from '@/lib/ai/availability';
import { serverGateway } from '@/lib/ai/server';
import { speechToText } from '@/lib/ai/stt';
import { retranscribeClips, vocabularyPrompt, type AudioClip } from './retranscribe';
import { makeProgressWriter } from './progress';
import { runPipeline, type PipelineInput, type PipelineOutput, type Step } from './run';
import type { CaptureItem, IndicatorDoc } from './types';

/** Pipeline input plus the observation columns the save step needs, so it never re-reads them. */
export type LoadedPipelineInput = PipelineInput & {
  frameworkVersionId: string;
  educatorId: string;
  /** TRUE values indicators (code → id + their framework version), when the centre uses the values lens. */
  values?: { versionId: string; ids: Map<string, string> };
};

/** Load everything the pipeline needs (service role — runs after the leader's End). */
export async function loadPipelineInput(admin: SupabaseClient, observationId: string): Promise<LoadedPipelineInput> {
  const { data: o, error } = await admin
    .from('observation')
    .select('id, org_id, centre_id, educator_id, class_id, focus_goal_ids, framework_version_id, class:class_id(level), educator:educator_id(full_name, locale), centre:centre_id(true_lens)')
    .eq('id', observationId)
    .single();
  if (error || !o) throw new Error(`observation not found: ${error?.message}`);

  const [{ data: items }, { data: roster }, { data: docs }, { data: goals }] = await Promise.all([
    admin.from('capture_item').select('id, kind, t_offset_ms, text, transcript, storage_path').eq('observation_id', observationId).order('t_offset_ms'),
    // Whole-centre roster: children move between rooms, and a name from another class must still be redacted.
    admin.from('class_roster').select('child_name, aliases, centre_id').eq('centre_id', o.centre_id),
    admin.from('indicator').select('id, code, name, subdomain_code, subdomain_name, level_descriptors, look_fors').eq('framework_version_id', o.framework_version_id!),
    admin.from('idp_goal').select('id, current_level, target_level, indicator:indicator_id(code), idp!inner(educator_id, status)').eq('idp.educator_id', o.educator_id).eq('idp.status', 'active'),
  ]);
  // Agape TRUE values lens (PRD M4), only when the centre switched it on.
  let values: LoadedPipelineInput['values'];
  if ((o.centre as unknown as { true_lens?: boolean } | null)?.true_lens) {
    const { data: vs } = await admin
      .from('indicator')
      .select('id, code, framework_version_id, framework_version!inner(status, framework!inner(code))')
      .eq('framework_version.status', 'active')
      .eq('framework_version.framework.code', 'TRUE')
      .eq('org_id', o.org_id);
    const rows = (vs ?? []) as { id: string; code: string; framework_version_id: string }[];
    if (rows.length) values = { versionId: rows[0].framework_version_id, ids: new Map(rows.map((r) => [r.code, r.id])) };
  }
  const goalRows = (goals ?? []) as unknown as { id: string; current_level: number | null; target_level: number; indicator: { code: string } }[];
  const focusCodes = goalRows.filter((g) => (o.focus_goal_ids ?? []).includes(g.id)).map((g) => g.indicator.code);

  return {
    frameworkVersionId: o.framework_version_id!,
    educatorId: o.educator_id,
    orgId: o.org_id,
    observationId,
    items: (items ?? []) as CaptureItem[],
    roster: (roster ?? []) as { child_name: string; aliases: string[] }[],
    docs: (docs ?? []) as IndicatorDoc[],
    ctx: {
      focusIndicatorCodes: focusCodes,
      goals: goalRows.map((g) => ({ id: g.id, code: g.indicator.code, current_level: g.current_level, target_level: g.target_level })),
      educatorFirstName: ((o.educator as unknown as { full_name: string })?.full_name ?? '').split(' ')[0],
      classLevel: (o.class as unknown as { level: string } | null)?.level ?? null,
      // Growth notes are written for the educator, so draft them in the educator's own language.
      locale: (o.educator as unknown as { locale?: string } | null)?.locale ?? 'en',
    },
    lastLevels: goalRows.map((g) => `${g.indicator.code}: L${g.current_level ?? '?'}`).join(', '),
    valuesLens: !!values,
    values,
  };
}

export async function savePipelineOutput(admin: SupabaseClient, input: LoadedPipelineInput, out: PipelineOutput) {
  const org = input.orgId;
  const obs = input.observationId;
  // idempotent re-run: clear previous AI output (only while still a draft). Tags reference evidence
  // units, so that pair stays ordered; the card delete and the version lookup are independent.
  const [, , { data: maxV }] = await Promise.all([
    (async () => {
      await admin.from('tag').delete().eq('observation_id', obs);
      await admin.from('evidence_unit').delete().eq('observation_id', obs);
    })(),
    admin.from('coaching_card').delete().eq('observation_id', obs).eq('status', 'draft'),
    admin.from('narrative').select('version').eq('observation_id', obs).order('version', { ascending: false }).limit(1).maybeSingle(),
  ]);

  if (out.units.length) {
    const { error } = await admin.from('evidence_unit').insert(
      out.units.map((u) => ({ id: u.id, org_id: org, observation_id: obs, idx: u.idx, text: u.text, start_ms: u.start_ms, end_ms: u.end_ms, capture_item_ids: u.capture_item_ids })),
    );
    if (error) throw new Error(`evidence: ${error.message}`);
  }
  const docByCode = new Map(input.docs.map((d) => [d.code, d]));
  // Tags and cards are independent once the evidence units exist; the narrative stays after the tags
  // so a failed tag insert never leaves a stray narrative version behind.
  const [{ error: tagErr }] = await Promise.all([
    out.tags.length
      ? admin.from('tag').insert(
          out.tags.map((t) => ({
            org_id: org, observation_id: obs, evidence_unit_id: t.unitId, indicator_id: docByCode.get(t.indicator)!.id, framework_version_id: input.frameworkVersionId,
            level: t.level, valence: t.valence, confidence: t.confidence, reason: t.reason, source: 'ai', state: 'suggested',
          })),
        )
      : Promise.resolve({ error: null }),
    out.cards.length
      ? admin.from('coaching_card').insert(
          out.cards.map((c) => ({ org_id: org, observation_id: obs, educator_id: input.educatorId, indicator_id: docByCode.get(c.indicator)?.id ?? null, title: c.title, body: c.body, status: 'draft' })),
        )
      : Promise.resolve({ error: null }),
  ]);
  if (tagErr) throw new Error(`tags: ${tagErr.message}`);
  // Values lens: a separate set of read-only tags on the TRUE framework (level is not meaningful here).
  if (input.values && out.valueTags.length) {
    const { error: vErr } = await admin.from('tag').insert(
      out.valueTags
        .filter((v) => input.values!.ids.has(v.code))
        .map((v) => ({
          org_id: org, observation_id: obs, evidence_unit_id: v.unitId, indicator_id: input.values!.ids.get(v.code)!, framework_version_id: input.values!.versionId,
          level: 1, valence: 'glow', confidence: v.confidence, reason: v.reason, source: 'ai', state: 'suggested',
        })),
    );
    if (vErr) throw new Error(`values: ${vErr.message}`);
  }
  const { error: nErr } = await admin.from('narrative').insert({ org_id: org, observation_id: obs, version: (maxV?.version ?? 0) + 1, author: 'ai', content: out.narrative });
  if (nErr) throw new Error(`narrative: ${nErr.message}`);
  await admin.from('observation').update({ status: 'ai_draft', pipeline_step: `done:${out.mode}` }).eq('id', obs);
}

/** Run the whole pipeline for one observation and persist the AI draft. Never throws to the caller. */
export async function processObservation(admin: SupabaseClient, observationId: string, opts: { retranscribe?: boolean } = {}) {
  const progress = makeProgressWriter(admin, observationId);
  try {
    const input = await loadPipelineInput(admin, observationId);
    const out = await runPipeline(input, {
      gateway: serverGateway(),
      setStep: (s: Step) => progress.set(s),
      newId: randomUUID,
      // Regenerate skips it: the clips already carry their second-pass text.
      retranscribe: aiMode() === 'ai' && opts.retranscribe !== false ? (items) => secondPass(admin, input, items) : undefined,
    });
    await progress.flush();
    await savePipelineOutput(admin, input, out);
    return { ok: true as const, mode: out.mode };
  } catch (e) {
    await progress.flush();
    await admin.from('observation').update({ pipeline_step: `error:${e instanceof Error ? e.message.slice(0, 120) : 'unknown'}` }).eq('id', observationId);
    return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Step 1 second pass: re-transcribe each stored clip with the accurate model; improvements are saved on the clip. */
async function secondPass(admin: SupabaseClient, input: LoadedPipelineInput, items: PipelineInput['items']) {
  const vocab = vocabularyPrompt(input.docs, [input.ctx.educatorFirstName, input.ctx.classLevel]);
  const res = await retranscribeClips(items, items as AudioClip[], vocab, {
    download: async (path) => {
      const { data, error } = await admin.storage.from('capture').download(path);
      if (error || !data) throw new Error(error?.message ?? 'download failed');
      return new Uint8Array(await data.arrayBuffer());
    },
    transcribe: (audio, prompt) => speechToText(audio, { pass: 'final', prompt, signal: AbortSignal.timeout(15_000) }),
    save: async (id, transcript) => {
      await admin.from('capture_item').update({ transcript }).eq('id', id);
    },
  });
  if (res.skipped) console.warn(`pipeline: second-pass STT skipped ${res.skipped} clip(s) for ${input.observationId} (time budget)`);
  return res.items;
}
