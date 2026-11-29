import { expect, test } from './fixtures';
import { adminDb } from './db';
import { PERSONA, signInAs } from './helpers';

/** PRD §11: raw media (may show children) is deleted 14 days after approval, with a deletion record. */
test.describe('Restricted media retention', () => {
  test('the daily job deletes media past 14 days after approval, keeps newer media, and the educator sees it', async ({ page, request }) => {
    const db = adminDb();
    const { data: aisha } = await db.from('app_user').select('id').eq('full_name', PERSONA.aisha).single();
    const { data: shared } = await db
      .from('observation')
      .select('id, org_id, status')
      .eq('educator_id', aisha!.id)
      .in('status', ['shared', 'acknowledged', 'discussed'])
      .not('approved_at', 'is', null)
      .order('scheduled_at')
      .limit(2);
    expect(shared!.length).toBe(2);
    const [oldObs, newObs] = shared!;
    const day = 86_400_000;
    await db.from('observation').update({ approved_at: new Date(Date.now() - 20 * day).toISOString() }).eq('id', oldObs.id);
    await db.from('observation').update({ approved_at: new Date(Date.now() - 2 * day).toISOString() }).eq('id', newObs.id);

    // one stored photo on each
    const put = async (obsId: string, orgId: string) => {
      const path = `${orgId}/${obsId}/photo-retention-${Date.now()}.jpg`;
      const up = await db.storage.from('capture').upload(path, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { contentType: 'image/jpeg' });
      expect(up.error).toBeNull();
      const { data: item, error } = await db.from('capture_item').insert({ org_id: orgId, observation_id: obsId, kind: 'photo', seq: 900_000 + Math.floor(Math.random() * 99_999), t_offset_ms: 1000, storage_path: path }).select('id').single();
      expect(error).toBeNull();
      return { path, id: item!.id as string };
    };
    const oldItem = await put(oldObs.id, oldObs.org_id);
    const newItem = await put(newObs.id, newObs.org_id);

    // the job refuses callers without the cron secret
    expect((await request.get('/api/cron/media-retention')).status()).toBe(401);
    const res = await request.get('/api/cron/media-retention', { headers: { Authorization: 'Bearer e2e-cron-secret' } });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.deleted).toBeGreaterThanOrEqual(1);

    // old: file gone from storage and path cleared; new: untouched
    expect((await db.storage.from('capture').download(oldItem.path)).error).not.toBeNull();
    expect((await db.from('capture_item').select('storage_path').eq('id', oldItem.id).single()).data!.storage_path).toBeNull();
    expect((await db.storage.from('capture').download(newItem.path)).error).toBeNull();
    expect((await db.from('capture_item').select('storage_path').eq('id', newItem.id).single()).data!.storage_path).toBe(newItem.path);

    // the deletion record, visible to the educator
    const { data: audit } = await db.from('audit_log').select('detail').eq('action', 'media_deleted').eq('entity_id', oldObs.id);
    expect(audit!.length).toBe(1);
    await signInAs(page, 'aisha');
    await page.goto('/preferences');
    await expect(page.getByRole('region', { name: 'Who accessed your records' })).toContainText('raw audio and photos deleted on schedule');

    // a second run finds nothing more to do for that observation (idempotent)
    const again = await (await request.get('/api/cron/media-retention', { headers: { Authorization: 'Bearer e2e-cron-secret' } })).json();
    expect(again.failed).toBe(0);
    const { data: audit2 } = await db.from('audit_log').select('id').eq('action', 'media_deleted').eq('entity_id', oldObs.id);
    expect(audit2!.length).toBe(1);
    await db.storage.from('capture').remove([newItem.path]);
  });
});
