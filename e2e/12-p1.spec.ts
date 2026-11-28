import { createHmac } from 'node:crypto';
import type { Browser, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { adminDb } from './db';
import { axe, clickUntilUrl, PERSONA, signInAs } from './helpers';

/** RFC 6238 TOTP (SHA-1, 30 s, 6 digits) from a base32 secret — what an authenticator app computes. */
function totp(secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

const userId = async (name: string) => (await adminDb().from('app_user').select('id').eq('full_name', name).single()).data!.id as string;
const CRON = { Authorization: 'Bearer e2e-cron-secret' };

test.describe('P1 features', () => {
  test('PDPA: download my data, ask for a correction, the admin answers', async ({ page }) => {
    await signInAs(page, 'aisha');
    await page.goto('/preferences');
    const res = await page.request.get('/api/me/export');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-disposition']).toMatch(/attachment; filename="tend-my-data-/);
    const data = await res.json();
    expect(data.profile[0].full_name).toBe(PERSONA.aisha);
    expect(Array.isArray(data.reflections)).toBe(true);
    await page.getByLabel('Ask for a correction').fill('My class is listed as K1 Sunflower but I moved to K1 Rainbow.');
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.getByText('Request sent')).toBeVisible();
    await axe(page);

    await signInAs(page, 'admin');
    const box = page.getByRole('region', { name: /Correction requests/ });
    await expect(box).toContainText('K1 Rainbow');
    await box.getByLabel(`Answer to ${PERSONA.aisha}`).fill('Updated your class to K1 Rainbow.');
    await box.getByRole('button', { name: 'Corrected' }).click();
    await expect(page.getByText('Answered', { exact: true })).toBeVisible();

    await signInAs(page, 'aisha');
    await page.goto('/preferences');
    await expect(page.getByRole('list', { name: 'Your correction requests' })).toContainText('Answer: Updated your class to K1 Rainbow.');
  });

  test('champion dashboard: onboarding progress per centre, counts only', async ({ page }) => {
    await signInAs(page, 'daniel');
    await page.getByRole('link', { name: 'Onboarding' }).first().click();
    await expect(page.getByRole('heading', { name: 'Onboarding progress' })).toBeVisible();
    await expect(page.getByRole('rowheader')).toHaveCount(3);
    await expect(page.getByRole('row', { name: /Punggol/ })).toContainText(/\d+ of \d+/);
    await axe(page);
  });

  test('development summary: private until shared; the leader’s view is logged for the educator', async ({ page }) => {
    const aisha = await userId(PERSONA.aisha);
    await signInAs(page, 'sandra');
    await page.goto(`/educators/${aisha}/summary`);
    await expect(page.getByText('This educator has not shared their development summary.')).toBeVisible();

    await signInAs(page, 'aisha');
    await page.goto('/growth');
    await clickUntilUrl(page, page.getByRole('link', { name: /Development summary/ }), /\/growth\/summary$/);
    await expect(page.getByRole('heading', { level: 1, name: PERSONA.aisha })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save as PDF' })).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/\d+\s*%/);
    await page.getByRole('switch', { name: 'Share this summary with my Centre Leader' }).click();
    await expect(page.getByText('Shared with your Centre Leader')).toBeVisible();
    await axe(page);

    await signInAs(page, 'sandra');
    await page.goto(`/educators/${aisha}/summary`);
    await expect(page.getByRole('heading', { level: 1, name: PERSONA.aisha })).toBeVisible();

    await signInAs(page, 'aisha');
    await page.goto('/preferences');
    await expect(page.getByRole('region', { name: 'Who accessed your records' })).toContainText('viewed · development summary');
  });

  test('gentle nudge: the daily job asks once, and “Not yet” is fine', async ({ page, request }) => {
    const db = adminDb();
    const aisha = await userId(PERSONA.aisha);
    const { data: card } = await db.from('coaching_card').select('id, observation_id').eq('educator_id', aisha).eq('status', 'approved').limit(1).single();
    await db.from('observation').update({ shared_at: new Date(Date.now() - 5 * 86_400_000).toISOString() }).eq('id', card!.observation_id);
    await db.from('strategy_attempt').delete().eq('coaching_card_id', card!.id);
    await db.from('notification').delete().eq('user_id', aisha).eq('kind', 'nudge');
    expect((await request.get('/api/cron/nudges')).status()).toBe(401);
    const run = await (await request.get('/api/cron/nudges', { headers: CRON })).json();
    expect(run.ok).toBe(true);
    expect(run.sent).toBeGreaterThanOrEqual(1);
    const again = await (await request.get('/api/cron/nudges', { headers: CRON })).json();
    expect(again.sent).toBe(0); // never twice for the same card

    await signInAs(page, 'aisha');
    const nudge = page.getByRole('region', { name: /Did you get to try/ });
    await expect(nudge).toBeVisible();
    await nudge.getByRole('button', { name: 'Not yet' }).click();
    await expect(page.getByText('No worries')).toBeVisible();
    await expect(nudge).toHaveCount(0);
  });

  test('centre PD plan: combined demand with CSV export', async ({ page }) => {
    await signInAs(page, 'sandra');
    await page.goto('/insights');
    await expect(page.getByRole('heading', { name: /Centre PD plan/ })).toBeVisible();
    const csv = await page.request.get('/api/insights/pd-plan');
    expect(csv.status()).toBe(200);
    expect((await csv.text()).split('\n')[0]).toBe('course,provider,tier,mode,next_run,educators_waiting,endorsed,proposed,done,combined_hours,combined_fee_sgd,funded,goals');
  });

  test('batch review: shortcuts help, and A asks before sharing', async ({ page }) => {
    await signInAs(page, 'sandra');
    await page.goto('/reviews');
    await clickUntilUrl(page, page.getByRole('main').getByRole('link').filter({ hasText: PERSONA.ravi }).first(), /\/reviews\/[0-9a-f-]{36}$/);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('a');
    const confirm = page.getByRole('dialog', { name: /Share these growth notes with Ravi/ });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toHaveCount(0);
  });

  test('centre settings: TRUE values lens and class consent (logged)', async ({ page }) => {
    await signInAs(page, 'sandra');
    await page.goto('/settings');
    await page.getByRole('switch', { name: 'Agape TRUE values lens' }).click();
    await expect(page.getByText('Saved').first()).toBeVisible();
    const { data: cls } = await adminDb().from('class').select('id, name, centre:centre_id!inner(name)').eq('centre.name', 'Punggol').order('name').limit(1).single();
    await page.getByRole('switch', { name: `Classroom audio consent for ${cls!.name}` }).click();
    await expect(page.getByRole('switch', { name: `Classroom audio consent for ${cls!.name}` })).toHaveAttribute('aria-checked', 'true');
    await axe(page);
    const { data: centre } = await adminDb().from('centre').select('true_lens').eq('name', 'Punggol').single();
    expect(centre!.true_lens).toBe(true);

    // ambient audio is offered only for a class with consent on file
    await page.goto('/observe');
    await page.getByLabel('Educator').selectOption({ label: PERSONA.farah });
    await page.getByLabel('Class').selectOption({ label: cls!.name });
    await page.getByLabel('Activity').fill('Room audio check');
    await page.getByLabel('When (Singapore time)').fill('2026-12-20T09:30');
    await page.getByRole('button', { name: 'Schedule' }).click();
    await clickUntilUrl(page, page.getByRole('link', { name: /Room audio check/ }), /\/observe\/[0-9a-f-]{36}$/);
    await page.getByRole('button', { name: 'Start observation' }).click();
    await expect(page.getByRole('radio', { name: 'Room audio' })).toBeVisible();
    await page.getByRole('radio', { name: 'Room audio' }).click();
    await expect(page.getByRole('button', { name: 'Record room audio' })).toBeVisible();
  });

  test('mentors observe only the educators their leader allows, and hand drafts back', async ({ page, browser }) => {
    const email = `mo.mentor.${Date.now()}@example.org`;
    await signInAs(page, 'admin');
    await page.getByLabel('Full name').fill('Mo Mentor');
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Role').selectOption({ label: 'Mentor' });
    await page.getByLabel('Centre').selectOption({ label: 'Punggol' });
    await page.getByRole('button', { name: 'Create account' }).click();
    const temp = (await page.getByLabel('Temporary password').textContent())!.trim();

    await signInAs(page, 'sandra');
    await page.goto('/settings');
    const rules = page.getByRole('group', { name: 'Mo Mentor may observe' });
    await rules.getByLabel(PERSONA.ravi).check();
    await expect(page.getByText('Saved').first()).toBeVisible();

    const mentor = await (browser as Browser).newPage();
    await mentor.goto('/login');
    await mentor.locator('#email').fill(email);
    await mentor.locator('#password').fill(temp);
    await mentor.locator('form').filter({ has: mentor.locator('#password') }).getByRole('button').click();
    await expect(mentor).toHaveURL(/\/change-password$/);
    const mine = 'mentor walks the garden 4';
    await mentor.locator('#password').fill(mine);
    await mentor.locator('#confirm').fill(mine);
    await mentor.getByRole('button', { name: 'Save password' }).click();
    await expect(mentor).toHaveURL(/\/onboarding$/, { timeout: 20_000 });
    await mentor.getByRole('button', { name: 'English' }).click();
    await mentor.getByRole('button', { name: 'Continue' }).click();
    await mentor.getByRole('button', { name: 'Skip intro' }).click();
    await mentor.getByRole('button', { name: 'Yes, that’s me' }).click();
    await mentor.getByLabel('I have read how Tend uses AI and my data.').check();
    await mentor.getByRole('button', { name: 'Start using Tend' }).click();
    await expect(mentor).toHaveURL(/\/observe$/, { timeout: 20_000 });
    // a mentor's menu: Observe, Reviews, Settings — no centre-wide views
    const nav = mentor.getByRole('navigation', { name: 'Main navigation' }).first();
    await expect(nav.getByRole('link', { name: 'Today' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Observe' })).toBeVisible();
    await expect(mentor.getByLabel('Educator')).toBeVisible();
    await expect(mentor.getByLabel('Educator').locator('option')).toHaveText(['Choose…', PERSONA.ravi]);
    await mentor.goto('/insights');
    await expect(mentor).toHaveURL(/\/observe$/);
    await mentor.close();
  });

  test('help assistant answers from the user guide, with a link', async ({ page }) => {
    await signInAs(page, 'aisha');
    await page.goto('/help');
    await page.getByRole('button', { name: 'How do I save my plan as a PDF?' }).click();
    const fromGuide = page.getByRole('region', { name: 'From the user guide' });
    await expect(fromGuide.getByRole('heading', { name: 'Development summary (save as PDF)' })).toBeVisible();
    await expect(fromGuide.getByRole('link', { name: 'Go there' }).first()).toHaveAttribute('href', '/growth/summary');
    await axe(page);
  });

  test('Practice Studio runs a whole observation and saves nothing', async ({ page }) => {
    const before = (await adminDb().from('observation').select('id', { count: 'exact', head: true })).count;
    await signInAs(page, 'sandra');
    await page.goto('/practice');
    await page.getByRole('button', { name: 'Play the sample dictation' }).click();
    await page.getByRole('button', { name: 'End and see the draft' }).click();
    await expect(page.getByRole('heading', { name: 'The draft' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/replaced \d+ times with “Child A\/B”/)).toBeVisible();
    await expect(page.locator('main')).not.toContainText('Wei Ling');
    expect((await adminDb().from('observation').select('id', { count: 'exact', head: true })).count).toBe(before);
    await axe(page);
  });

  test('two-step sign-in: set up with an authenticator code, then required at the next sign-in', async ({ page }) => {
    await signInAs(page, 'ravi');
    await page.goto('/preferences');
    await page.getByRole('link', { name: 'Set up two-step sign-in' }).click();
    const secret = (await page.getByLabel('Setup key').textContent({ timeout: 20_000 }))!.trim();
    await page.getByLabel('6-digit code from the app').fill(totp(secret));
    await page.getByRole('button', { name: 'Turn on' }).click();
    await expect(page).toHaveURL(/\/preferences$/, { timeout: 20_000 });
    await expect(page.getByText(/^On\. After your password/)).toBeVisible();

    await signInAs(page, 'ravi').catch(() => {});
    await expect(page).toHaveURL(/\/mfa/, { timeout: 20_000 });
    await page.goto('/home');
    await expect(page).toHaveURL(/\/mfa/); // nothing else until the code
    // …and the API refuses a password-only session too (middleware does not run on /api)
    for (const url of ['/api/me/export', '/api/metrics/sandbox']) {
      const res = await page.request.get(url);
      expect(res.status(), url).toBe(403);
    }
    await page.getByLabel('6-digit code from the app').fill('000000');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText(/^That code did not work/)).toBeVisible();
    await page.getByLabel('6-digit code from the app').fill(totp(secret));
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(/\/home$/, { timeout: 20_000 });

    // tidy up so other runs start without it
    await page.goto('/preferences');
    await page.getByRole('button', { name: 'Turn off' }).click();
    await expect(page.getByText('Two-step sign-in is off')).toBeVisible();
  });

  test('Tamil: the interface switches to தமிழ், untranslated screens fall back to English; no SSO buttons unless configured', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Sign in with Microsoft' })).toHaveCount(0);
    await signInAs(page, 'farah');
    await page.goto('/preferences');
    await page.getByRole('button', { name: 'தமிழ்' }).click();
    await page.getByRole('button', { name: 'Save preferences' }).click();
    await expect(page).toHaveURL(/\/ta\/preferences$/, { timeout: 20_000 });
    await expect(page.locator('html')).toHaveAttribute('lang', 'ta-SG');
    await expect(page.getByRole('heading', { name: 'உங்கள் அமைப்புகள்' })).toBeVisible();
    await page.goto('/ta/home');
    await expect(page.getByRole('heading', { name: /வணக்கம்/ })).toBeVisible();
    await axe(page);
    await page.goto('/ta/preferences');
    await page.getByRole('button', { name: 'English' }).click();
    await page.getByRole('button', { name: 'விருப்பங்களைச் சேமி' }).click();
    await expect(page).toHaveURL(/\/preferences$/, { timeout: 20_000 });
  });

  test('live co-editing: educator and leader see each other on the plan, and saves appear without reloading', async ({ page, browser }) => {
    const farah = await userId(PERSONA.farah);
    await signInAs(page, 'farah');
    await page.goto('/growth');
    await page.getByRole('button', { name: 'Revise plan' }).click();
    const mine = page.locator('ol > li.tend-card').first();
    await expect(mine).toBeVisible({ timeout: 30_000 });

    const leader = await (browser as Browser).newPage();
    await signInAs(leader, 'sandra');
    await leader.goto(`/educators/${farah}`);
    const theirs = leader.locator('ol > li.tend-card').first();
    await expect(theirs).toBeVisible();

    // presence: each sees the other
    await expect(page.getByRole('status').filter({ hasText: 'Sandra Tan also has this plan open' })).toBeVisible({ timeout: 20_000 });
    await expect(leader.getByRole('status').filter({ hasText: `${PERSONA.farah} also has this plan open` })).toBeVisible({ timeout: 20_000 });

    // the leader changes the first goal's target; it shows on the educator's screen without a reload
    const l3 = (p: typeof theirs) => p.getByRole('radiogroup').nth(1).getByRole('radio', { name: /Level 3/ });
    const level = (await l3(theirs).getAttribute('aria-checked')) === 'true' ? 2 : 3; // pick the one not chosen yet
    const target = (p: typeof theirs) => p.getByRole('radiogroup').nth(1).getByRole('radio', { name: new RegExp(`Level ${level}`) });
    await expect(target(mine)).toHaveAttribute('aria-checked', 'false');
    await target(theirs).click();
    await expect(target(theirs)).toHaveAttribute('aria-checked', 'true');
    await expect(target(mine)).toHaveAttribute('aria-checked', 'true', { timeout: 20_000 });
    await leader.close();
  });

  test('framework registry: upload a new version, compare, re-map, activate', async ({ page }) => {
    await signInAs(page, 'admin');
    await page.goto('/registry');
    await clickUntilUrl(page, page.getByRole('link', { name: 'Upload a new version' }), /\/registry\/update$/);
    // Agape's own TRUE framework, so other specs keep the seeded QTT version.
    await page.getByRole('button', { name: /Try a sample update of Agape TRUE values/ }).click();
    await expect(page.getByRole('heading', { name: /What changed in Agape TRUE values/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('renamed', { exact: true })).toBeVisible();
    await expect(page.getByText('removed', { exact: true })).toBeVisible();
    await expect(page.getByText(/This moves \d+ current or draft plan goals/)).toBeVisible();
    await expect(page.getByText(/shared by every operator/)).toHaveCount(0);
    await axe(page);
    const activate = page.getByRole('button', { name: /^Activate version/ });
    await expect(activate).toBeDisabled();
    await page.getByLabel(/I have checked the changes/).check();
    await activate.click();
    await expect(page).toHaveURL(/\/registry$/, { timeout: 30_000 });
    const { data: versions } = await adminDb().from('framework_version').select('version, status, framework:framework_id!inner(code)').eq('framework.code', 'TRUE');
    expect((versions ?? []).filter((v) => v.status === 'active').map((v) => v.version)[0]).toMatch(/-mock$/);
    expect((await adminDb().from('framework_remap').select('id', { count: 'exact', head: true })).count).toBe(1);
  });
});

export type { Page };
