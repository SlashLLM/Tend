'use server';
import { revalidatePath } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { diffFramework, FrameworkUpload, impactOf, type FrameworkDiff, type FrameworkIndicator } from '@/lib/framework-diff';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Framework Registry updates (PRD M8, §13 "Framework updates: upload → compare → re-map → … →
 * activate"). HQ/admin only. A framework shared by every operator (QTT, org_id null) can only be
 * activated by an admin. Old records keep the version they were made with; current and draft plans
 * move to the new indicators through the approved mapping.
 */
type Editor = { userId: string; orgId: string; isAdmin: boolean };

async function editor(): Promise<Editor> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { data: ms } = await supabase.from('membership').select('role, org_id').eq('user_id', user.id).is('centre_id', null);
  const roles = (ms ?? []).map((m) => m.role as string);
  if (!roles.some((r) => r === 'hq' || r === 'admin')) throw new Error('HQ or admin only');
  return { userId: user.id, orgId: (ms ?? [])[0].org_id as string, isAdmin: roles.includes('admin') };
}

async function activeVersion(admin: SupabaseClient, ed: Editor, code: string) {
  // Prefer the organisation's own framework of that code (e.g. TRUE), else the shared one (e.g. QTT).
  const { data: fws } = await admin.from('framework').select('id, org_id, code, name').eq('code', code);
  const fw = (fws ?? []).find((f) => f.org_id === ed.orgId) ?? (fws ?? []).find((f) => f.org_id === null);
  if (!fw) throw new Error(`No framework “${code}”`);
  const { data: v } = await admin.from('framework_version').select('id, version').eq('framework_id', fw.id).eq('status', 'active').order('activated_at', { ascending: false }).limit(1).maybeSingle();
  if (!v) throw new Error('That framework has no active version');
  const { data: inds } = await admin
    .from('indicator')
    .select('id, code, name, domain_code, domain_name, subdomain_code, subdomain_name, level_descriptors, look_fors, age_band')
    .eq('framework_version_id', v.id);
  return { fw, version: v, indicators: (inds ?? []) as (FrameworkIndicator & { id: string; age_band: string })[] };
}

/** How many of this organisation's records point at each current indicator code. */
async function countsByCode(admin: SupabaseClient, orgId: string, indicators: { id: string; code: string }[]) {
  const ids = indicators.map((i) => i.id);
  const codeOf = new Map(indicators.map((i) => [i.id, i.code]));
  const [{ data: tags }, { data: goals }, { data: courses }] = await Promise.all([
    admin.from('tag').select('indicator_id').eq('org_id', orgId).in('indicator_id', ids),
    admin.from('idp_goal').select('indicator_id, idp:idp_id!inner(status)').eq('org_id', orgId).in('idp.status', ['active', 'draft']).in('indicator_id', ids),
    admin.from('pd_activity').select('indicator_codes').or(`org_id.eq.${orgId},org_id.is.null`),
  ]);
  const out: Record<string, { tags: number; goals: number; courses: number }> = {};
  const bump = (code: string | undefined, k: 'tags' | 'goals' | 'courses') => {
    if (!code) return;
    out[code] ??= { tags: 0, goals: 0, courses: 0 };
    out[code][k]++;
  };
  for (const t of tags ?? []) bump(codeOf.get(t.indicator_id), 'tags');
  for (const g of goals ?? []) bump(codeOf.get(g.indicator_id), 'goals');
  const codes = new Set(indicators.map((i) => i.code));
  for (const c of courses ?? []) for (const code of (c.indicator_codes as string[]) ?? []) if (codes.has(code)) bump(code, 'courses');
  return out;
}

export type FrameworkPreview = {
  framework: string;
  frameworkName: string;
  shared: boolean;
  fromVersion: string;
  toVersion: string;
  diff: FrameworkDiff;
  counts: Record<string, { tags: number; goals: number; courses: number }>;
  impact: ReturnType<typeof impactOf>;
  newCodes: { code: string; name: string }[];
};

function parseUpload(raw: string) {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error('That file is not valid JSON');
  }
  const parsed = FrameworkUpload.safeParse(json);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'That file does not look like a framework');
  return parsed.data;
}

/** Step 1–2: compare the uploaded version with the active one and count what a re-map would touch. */
export async function previewFrameworkUpdate(raw: string): Promise<FrameworkPreview> {
  z.string().max(2_000_000).parse(raw);
  const ed = await editor();
  const up = parseUpload(raw);
  const admin = createAdminClient();
  const cur = await activeVersion(admin, ed, up.framework);
  if (cur.fw.org_id === null && !ed.isAdmin) throw new Error('Only an admin can update a framework shared by every operator');
  if (up.version === cur.version.version) throw new Error(`Version ${up.version} is already active`);
  const diff = diffFramework(cur.indicators, up.indicators);
  const counts = await countsByCode(admin, ed.orgId, cur.indicators);
  return {
    framework: up.framework,
    frameworkName: cur.fw.name,
    shared: cur.fw.org_id === null,
    fromVersion: cur.version.version,
    toVersion: up.version,
    diff,
    counts,
    impact: impactOf(diff.mapping, counts),
    newCodes: up.indicators.map((i) => ({ code: i.code, name: i.name })),
  };
}

/** Step 3–4: approve the mapping and activate the new version. */
export async function activateFrameworkUpdate(raw: string, mapping: Record<string, string | null>) {
  z.string().max(2_000_000).parse(raw);
  const map = z.record(z.string(), z.string().nullable()).parse(mapping);
  const ed = await editor();
  const up = parseUpload(raw);
  const admin = createAdminClient();
  const cur = await activeVersion(admin, ed, up.framework);
  if (cur.fw.org_id === null && !ed.isAdmin) throw new Error('Only an admin can update a framework shared by every operator');
  const newCodes = new Set(up.indicators.map((i) => i.code));
  for (const [from, to] of Object.entries(map)) if (to !== null && !newCodes.has(to)) throw new Error(`Mapping for ${from} points at an unknown code ${to}`);
  const counts = await countsByCode(admin, ed.orgId, cur.indicators);

  // 1. the new version and its indicators
  const { data: ver, error: vErr } = await admin
    .from('framework_version')
    .insert({ org_id: cur.fw.org_id, framework_id: cur.fw.id, version: up.version, status: 'draft' })
    .select('id')
    .single();
  if (vErr || !ver) throw new Error(vErr?.message ?? 'Could not create the version');
  const ageBand = cur.indicators[0]?.age_band ?? '2-6';
  const { data: inserted, error: iErr } = await admin
    .from('indicator')
    .insert(up.indicators.map((i) => ({ ...i, org_id: cur.fw.org_id, framework_version_id: ver.id, age_band: ageBand })))
    .select('id, code');
  if (iErr || !inserted) {
    await admin.from('framework_version').delete().eq('id', ver.id);
    throw new Error(iErr?.message ?? 'Could not add the indicators');
  }
  const newId = new Map(inserted.map((i) => [i.code as string, i.id as string]));
  const oldById = new Map(cur.indicators.map((i) => [i.id, i.code]));

  // 2. Skills Framework links follow the mapping (PRD rule 2: gap-to-skill mapping is data)
  const { data: links } = await admin.from('indicator_tsc_map').select('indicator_id, tsc_id, proficiency_level, org_id').in('indicator_id', cur.indicators.map((i) => i.id));
  const copied = (links ?? []).flatMap((l) => {
    const to = map[oldById.get(l.indicator_id) ?? ''] ?? null;
    return to && newId.has(to) ? [{ org_id: l.org_id, indicator_id: newId.get(to)!, tsc_id: l.tsc_id, proficiency_level: l.proficiency_level }] : [];
  });
  if (copied.length) await admin.from('indicator_tsc_map').upsert(copied, { onConflict: 'indicator_id,tsc_id', ignoreDuplicates: true });

  // 3. activate: the old version is retired, the new one becomes active
  await admin.from('framework_version').update({ status: 'retired' }).eq('id', cur.version.id);
  await admin.from('framework_version').update({ status: 'active', activated_at: new Date().toISOString() }).eq('id', ver.id);

  // 4. current and draft plans move to the new indicators; tags and shared notes keep their version
  const { data: goals } = await admin.from('idp_goal').select('id, indicator_id, idp:idp_id!inner(status)').eq('org_id', ed.orgId).in('idp.status', ['active', 'draft']).in('indicator_id', cur.indicators.map((i) => i.id));
  for (const g of goals ?? []) {
    const to = map[oldById.get(g.indicator_id) ?? ''] ?? null;
    if (to && newId.has(to)) await admin.from('idp_goal').update({ indicator_id: newId.get(to), framework_version_id: ver.id }).eq('id', g.id);
  }
  const renamed = Object.entries(map).filter(([from, to]) => to !== from);
  if (renamed.length) {
    const { data: courses } = await admin.from('pd_activity').select('id, indicator_codes').eq('org_id', ed.orgId);
    for (const c of courses ?? []) {
      const codes = (c.indicator_codes as string[]) ?? [];
      const nextCodes = [...new Set(codes.map((x) => (x in map ? map[x] : x)).filter((x): x is string => !!x))];
      if (JSON.stringify(nextCodes) !== JSON.stringify(codes)) await admin.from('pd_activity').update({ indicator_codes: nextCodes }).eq('id', c.id);
    }
  }

  const impact = impactOf(map, counts);
  await admin.from('framework_remap').insert({ org_id: ed.orgId, framework_code: up.framework, from_version_id: cur.version.id, to_version_id: ver.id, mapping: map, impact, approved_by: ed.userId });
  await admin.from('audit_log').insert({ org_id: ed.orgId, actor_id: ed.userId, action: 'framework_activate', entity: 'framework_version', entity_id: ver.id, detail: { framework: up.framework, from: cur.version.version, to: up.version, ...impact } });
  revalidatePath('/', 'layout');
  return { versionId: ver.id as string, impact };
}

/**
 * A sample next version built from the active one, so the compare/re-map screen can be tried without
 * a real file (clearly labelled "mock": one indicator renamed, one merged into a new one).
 */
export async function sampleFrameworkUpdate(code: string): Promise<string> {
  const ed = await editor();
  const admin = createAdminClient();
  const cur = await activeVersion(admin, ed, z.string().min(1).max(20).parse(code));
  const indicators = cur.indicators.map(({ code: c, name, domain_code, domain_name, subdomain_code, subdomain_name, level_descriptors, look_fors }) => ({ code: c, name, domain_code, domain_name, subdomain_code, subdomain_name, level_descriptors, look_fors }));
  const sorted = [...indicators].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const renamed = sorted[0];
  const merged = sorted.at(-1)!;
  const next = indicators
    .filter((i) => i.code !== merged.code)
    .map((i) => (i.code === renamed.code ? { ...i, name: `${i.name} (revised)` } : i));
  next.push({ ...merged, code: `${merged.code}-r`, name: `${merged.name} with Peers` });
  return JSON.stringify({ framework: code, version: `${cur.version.version}-mock`, indicators: next }, null, 2);
}
