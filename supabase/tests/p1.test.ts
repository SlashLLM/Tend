import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';
import { ID, sampleContent, seedAiDraft, seedWorld } from './fixtures';

/** Database rules for the P1 features (migration 0010). */
let t: TestDb;
const MENTOR = '00000000-0000-0000-0000-00000000aa01';

beforeAll(async () => {
  t = await createTestDb();
  await seedWorld(t);
  await t.db.query(`insert into auth.users (id, email) values ($1, 'mentor@t.test')`, [MENTOR]);
  await t.db.query(`insert into public.app_user (id, org_id, full_name, email) values ($1, $2, 'Mona Mentor', 'mentor@t.test')`, [MENTOR, ID.org]);
  await t.db.query(`insert into public.membership (org_id, user_id, centre_id, role) values ($1, $2, $3, 'mentor')`, [ID.org, MENTOR, ID.centreA]);
});

async function capturing(classId: string | null) {
  const [{ id }] = await t.q<{ id: string }>(ID.leaderA, `select public.schedule_observation($1, now() + interval '1 day', 20, $2, 'Play') as id`, [ID.eduA1, classId]);
  await t.q(ID.leaderA, `select public.start_capture($1)`, [id]);
  return id;
}
const ambient = (user: string, obs: string, seq: number) =>
  t.q(user, `insert into public.capture_item (org_id, observation_id, kind, seq, t_offset_ms) values ($1, $2, 'ambient_chunk', $3, 0)`, [ID.org, obs, seq]);

describe('ambient classroom audio needs parental consent on file', () => {
  it('is refused without a consenting class, accepted once the leader records consent', async () => {
    const noClass = await capturing(null);
    await expect(ambient(ID.leaderA, noClass, 1)).rejects.toThrow();
    const withClass = await capturing(ID.classA);
    await expect(ambient(ID.leaderA, withClass, 1)).rejects.toThrow();
    await expect(t.q(ID.eduA1, `select public.set_class_consent($1, true, true)`, [ID.classA])).rejects.toThrow(/leader/);
    await t.q(ID.leaderA, `select public.set_class_consent($1, true, true)`, [ID.classA]);
    await ambient(ID.leaderA, withClass, 2);
    const logged = await t.q<{ n: number }>(ID.admin, `select count(*)::int n from public.audit_log where action = 'consent_change' and entity_id = $1`, [ID.classA]);
    expect(logged[0].n).toBe(1);
  });
});

describe('mentors observe under the leader’s rules', () => {
  it('can schedule only educators the leader allowed, cannot approve, and hands drafts to the leader', async () => {
    await expect(t.q(MENTOR, `select public.schedule_observation($1, now() + interval '1 day', 20, null, 'Blocks')`, [ID.eduA1])).rejects.toThrow(/mentor the leader allowed/);
    await expect(t.q(MENTOR, `select public.set_mentor_rule($1, $2, $3)`, [MENTOR, ID.centreA, [ID.eduA1]])).rejects.toThrow(/leader/);
    await expect(t.q(ID.leaderA, `select public.set_mentor_rule($1, $2, $3)`, [MENTOR, ID.centreA, [ID.eduB1]])).rejects.toThrow(/own centre/);
    await t.q(ID.leaderA, `select public.set_mentor_rule($1, $2, $3)`, [MENTOR, ID.centreA, [ID.eduA1]]);
    const [{ id }] = await t.q<{ id: string }>(MENTOR, `select public.schedule_observation($1, now() + interval '1 day', 20, null, 'Blocks') as id`, [ID.eduA1]);
    await expect(t.q(MENTOR, `select public.schedule_observation($1, now() + interval '1 day', 20, null, 'Blocks')`, [ID.eduA2])).rejects.toThrow();
    // the mentor runs the capture as the observer…
    await t.q(MENTOR, `select public.start_capture($1)`, [id]);
    await t.q(MENTOR, `select public.end_capture($1)`, [id]);
    await t.db.query(`update public.observation set status = 'ai_draft' where id = $1`, [id]);
    // …but only a leader approves; the mentor hands it over
    await expect(t.q(MENTOR, `select public.approve_and_share($1, '{"glows":[],"grows":[],"next_step":{"text":"x","evidence_ids":[]}}', 0, 0)`, [id])).rejects.toThrow(/leader/);
    await t.q(MENTOR, `select public.hand_to_leader($1, null)`, [id]);
    const n = await t.q<{ n: number }>(ID.leaderA, `select count(*)::int n from public.notification where user_id = $1 and kind = 'draft_for_approval'`, [ID.leaderA]);
    expect(n[0].n).toBe(1);
    // mentors see their own rule; other leaders don't
    expect((await t.q(MENTOR, `select 1 from public.mentor_rule`)).length).toBe(1);
    expect((await t.q(ID.leaderB, `select 1 from public.mentor_rule`)).length).toBe(0);
  });
});

describe('data requests (PDPA)', () => {
  it('a person files and sees their own; only an admin resolves; the person is notified', async () => {
    await t.q(ID.eduA1, `insert into public.data_request (org_id, user_id, kind, body) values ($1, $2, 'correction', 'My title is wrong')`, [ID.org, ID.eduA1]);
    await expect(t.q(ID.eduA1, `insert into public.data_request (org_id, user_id, kind, body) values ($1, $2, 'correction', 'x')`, [ID.org, ID.eduA2])).rejects.toThrow();
    expect((await t.q(ID.eduA2, `select 1 from public.data_request`)).length).toBe(0);
    expect((await t.q(ID.leaderA, `select 1 from public.data_request`)).length).toBe(0);
    const [{ id }] = await t.q<{ id: string }>(ID.admin, `select id from public.data_request where user_id = $1`, [ID.eduA1]);
    await expect(t.q(ID.leaderA, `select public.resolve_data_request($1, 'done', 'fixed')`, [id])).rejects.toThrow(/admin/);
    await t.q(ID.admin, `select public.resolve_data_request($1, 'done', 'Fixed your title')`, [id]);
    const [r] = await t.q<{ status: string; response: string }>(ID.eduA1, `select status, response from public.data_request where id = $1`, [id]);
    expect(r).toEqual({ status: 'done', response: 'Fixed your title' });
    expect((await t.q(ID.eduA1, `select 1 from public.notification where kind = 'data_request_resolved'`)).length).toBe(1);
  });
});

describe('champion dashboard and summary sharing', () => {
  it('champion progress is for HQ/admin only and returns counts per centre', async () => {
    const rows = await t.q<{ centre_name: string; people: number }>(ID.hq, `select centre_name, people from public.champion_progress()`);
    expect(rows.map((r) => r.centre_name).sort()).toEqual(['Punggol', 'Tampines']);
    expect(rows.find((r) => r.centre_name === 'Punggol')!.people).toBeGreaterThanOrEqual(3);
    expect((await t.q(ID.leaderA, `select * from public.champion_progress()`)).length).toBe(0);
    expect((await t.q(ID.eduA1, `select * from public.champion_progress()`)).length).toBe(0);
  });

  it('the leader can see a summary-share consent, nothing else of consent', async () => {
    await t.q(ID.eduA1, `insert into public.consent (org_id, user_id, kind, version) values ($1, $2, 'ai_processing_notice', 'v'), ($1, $2, 'summary_share', 'v1')`, [ID.org, ID.eduA1]);
    expect((await t.q<{ kind: string }>(ID.leaderA, `select kind from public.consent where user_id = $1`, [ID.eduA1])).map((r) => r.kind)).toEqual(['summary_share']);
    expect((await t.q(ID.leaderB, `select 1 from public.consent where user_id = $1`, [ID.eduA1])).length).toBe(0);
  });
});

describe('values-lens tags stay read-only on approval (migration 0013)', () => {
  it('approving accepts confident QTT suggestions but never a TRUE lens tag', async () => {
    const TRUE_FW = '00000000-0000-0000-0000-0000000f0201';
    const TRUE_V1 = '00000000-0000-0000-0000-0000000f0202';
    const TRUST = '00000000-0000-0000-0000-0000000f0203';
    await t.db.exec(`
      insert into public.framework (id, org_id, code, name) values ('${TRUE_FW}', null, 'TRUE', 'Agape TRUE values');
      insert into public.framework_version (id, org_id, framework_id, version, status, activated_at) values ('${TRUE_V1}', null, '${TRUE_FW}', 'v1', 'active', now());
      insert into public.indicator (id, org_id, framework_version_id, code, name, domain_code, domain_name, subdomain_code, subdomain_name)
        values ('${TRUST}', null, '${TRUE_V1}', 'T', 'Trust', 'TRUE', 'Agape Values', 'TRUE', 'Values');`);
    const [{ id: obs }] = await t.q<{ id: string }>(ID.leaderA, `select public.schedule_observation($1, now() + interval '1 day', 20, null, 'Lens') as id`, [ID.eduA1]);
    await t.q(ID.leaderA, `select public.start_capture($1)`, [obs]);
    await t.q(ID.leaderA, `select public.end_capture($1)`, [obs]);
    const { ev } = await seedAiDraft(t, obs);
    const [{ id: lens }] = (await t.db.query<{ id: string }>(
      `insert into public.tag (org_id, observation_id, evidence_unit_id, indicator_id, framework_version_id, level, valence, confidence, reason, source, state)
       values ($1, $2, $3, $4, $5, 1, 'glow', 0.9, 'waited for every child', 'ai', 'suggested') returning id`,
      [ID.org, obs, ev, TRUST, TRUE_V1],
    )).rows;
    await t.q(ID.leaderA, `select public.approve_and_share($1, $2, 0.05)`, [obs, JSON.stringify(sampleContent(ev))]);
    const rows = (await t.db.query<{ id: string; state: string; fv: string }>(`select id, state, framework_version_id as fv from public.tag where observation_id = $1`, [obs])).rows;
    expect(rows.find((r) => r.id === lens)!.state).toBe('suggested');
    expect(rows.filter((r) => r.fv === ID.qttV1).map((r) => r.state).sort()).toEqual(['accepted', 'rejected']);
  });
});
