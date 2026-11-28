// Records the Tend walkthrough: real clicks and typing in a real browser, against the LOCAL Docker
// database and a local production build on :3100 (see demo/README.md). Writes raw videos plus
// demo/out/timeline.json (shots + narration cues) for demo/assemble.mjs.
//
// Usage: node demo/record.mjs <scratch dir with vo/ and durations.json>
import { createHmac } from 'node:crypto';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const SCRATCH = process.argv[2];
const OUT = path.join(SCRATCH, 'raw');
fs.mkdirSync(OUT, { recursive: true });
const DUR = JSON.parse(fs.readFileSync(path.join(SCRATCH, 'durations.json'), 'utf8'));
const BASE = 'http://localhost:3100';
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 412, height: 860 };
const SPLIT = { width: 940, height: 1100 }; // each half of the co-editing split screen
const FIX = path.resolve('e2e/fixtures');

const st = JSON.parse(execSync('pnpm exec supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
if (!/127\.0\.0\.1/.test(st.API_URL)) throw new Error('demo: database is not local — refusing');
const db = createClient(st.API_URL, st.SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cues = []; // { id, at } narration start times (wall clock ms)
const shots = []; // { kind, segs, from, to }
const segs = {}; // name → { video, t0 }

// ───────────── a visible cursor and click ripple (headless video has none) ─────────────
const CURSOR = `(() => {
  if (window.__demoCursor) return; window.__demoCursor = true;
  const add = () => {
    const c = document.createElement('div');
    c.id = '__cursor';
    c.style.cssText = 'position:fixed;left:-40px;top:-40px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(180,84,15,.35);border:2px solid rgba(180,84,15,.9);pointer-events:none;z-index:2147483647;transition:transform .12s ease;';
    document.documentElement.appendChild(c);
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', (e) => {
      c.style.transform = 'scale(.7)';
      const r = document.createElement('div');
      r.style.cssText = 'position:fixed;left:' + e.clientX + 'px;top:' + e.clientY + 'px;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;border:2px solid rgba(180,84,15,.8);pointer-events:none;z-index:2147483646;transition:all .45s ease-out;';
      document.documentElement.appendChild(r);
      requestAnimationFrame(() => { r.style.width = r.style.height = '44px'; r.style.margin = '-22px 0 0 -22px'; r.style.opacity = '0'; });
      setTimeout(() => r.remove(), 600);
    }, true);
    addEventListener('mouseup', () => { c.style.transform = 'scale(1)'; }, true);
  };
  if (document.documentElement) add(); else addEventListener('DOMContentLoaded', add);
})();`;

// ───────────── engine ─────────────
let browser;
async function seg(name, { phone = false, size } = {}) {
  const view = size ?? (phone ? PHONE : DESKTOP);
  const ctx = await browser.newContext({
    viewport: view,
    deviceScaleFactor: 1,
    isMobile: phone,
    hasTouch: phone,
    recordVideo: { dir: path.join(OUT, name), size: view },
    permissions: ['microphone'],
    locale: 'en-SG',
    timezoneId: 'Asia/Singapore',
    acceptDownloads: true,
  });
  await ctx.addInitScript(CURSOR);
  const page = await ctx.newPage();
  segs[name] = { t0: Date.now(), page, ctx, phone };
  return page;
}
async function endSeg(name) {
  const s = segs[name];
  const video = s.page.video();
  await s.ctx.close();
  s.video = await video.path();
}
function shotStart(kind, names) {
  shots.push({ kind, segs: names, from: Date.now(), to: null });
}
function shotEnd() {
  shots.at(-1).to = Date.now();
}
/** One narrated beat: the line plays from its start while the actions happen. */
async function say(id, act) {
  if (!(id in DUR)) throw new Error(`no narration for ${id}`);
  cues.push({ id, at: Date.now() });
  await Promise.all([act ? act() : null, sleep(DUR[id] * 1000 + 700)]);
}
/** A chapter card is rendered in assembly; record its place in the order. */
function card(id) {
  shots.push({ kind: 'card', id, from: null, to: null });
}

async function ready(page) {
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached', timeout: 30_000 }).catch(() => {});
  await sleep(400);
}
async function moveTo(page, loc) {
  await loc.waitFor({ state: 'visible', timeout: 30_000 });
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  const b = await loc.boundingBox();
  if (b) await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 20), { steps: 22 });
  await sleep(220);
}
async function click(page, loc) {
  await moveTo(page, loc);
  await loc.click();
  await sleep(450);
}
async function type(page, loc, text, delay = 55) {
  await click(page, loc);
  await loc.pressSequentially(text, { delay });
  await sleep(300);
}
async function pick(page, loc, label) {
  await moveTo(page, loc);
  await loc.selectOption({ label });
  await sleep(500);
}
async function glide(page, loc) {
  await loc.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  await sleep(1100);
}
async function wheel(page, dy, steps = 12) {
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, dy / steps);
    await sleep(60);
  }
  await sleep(500);
}
const nav = (page, name) => page.getByRole('navigation', { name: 'Main navigation' }).first().getByRole('link', { name, exact: true });
async function persona(page, name, locale = '') {
  await page.goto(`${BASE}${locale ? `/${locale}` : ''}/login`);
  await ready(page);
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 30_000 });
  await ready(page);
}
async function passwordSignIn(page, email, password, slow = true) {
  if (slow) {
    await type(page, page.locator('#email'), email, 40);
    await type(page, page.locator('#password'), password, 40);
  } else {
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
  }
  await click(page, page.locator('form').filter({ has: page.locator('#password') }).getByRole('button').first());
}
function totp(secret, at = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
const uid = async (name) => (await db.from('app_user').select('id').eq('full_name', name).single()).data.id;

// ───────────── the walkthrough ─────────────
async function main() {
  browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const NADIA = { name: 'Nadia Hassan', email: 'nadia.hassan@agape.example', pw: 'Story time is the best 7' };

  // Part 1 ─ Getting started
  card('c0');
  card('c1');
  {
    const p = await seg('p1');
    await p.goto(`${BASE}/login`);
    await ready(p);
    shotStart('full', ['p1']);
    await say('p1_intro', async () => {
      await click(p, p.getByRole('button', { name: /Agape IT Admin/ }));
      await p.waitForURL(/\/admin$/);
      await ready(p);
    });
    await say('p1_invite', async () => {
      await type(p, p.getByLabel('Full name'), NADIA.name);
      await type(p, p.getByLabel('Work email'), NADIA.email, 35);
      await pick(p, p.getByLabel('Role'), 'Educator');
      await pick(p, p.getByLabel('Centre'), 'Punggol');
      await click(p, p.getByRole('button', { name: 'Create account' }));
      await p.getByLabel('Temporary password').waitFor({ timeout: 20_000 });
    });
    NADIA.temp = (await p.getByLabel('Temporary password').textContent()).trim();
    await say('p1_temp', async () => {
      await moveTo(p, p.getByLabel('Temporary password'));
      await sleep(2500);
      await click(p, p.getByRole('button', { name: 'Done' }));
    });
    await say('p1_signin', async () => {
      await click(p, p.getByRole('button', { name: 'Sign out' }).first());
      await p.waitForURL(/\/login/);
      await ready(p);
      await passwordSignIn(p, NADIA.email, NADIA.temp);
      await p.waitForURL(/\/change-password$/, { timeout: 20_000 });
      await ready(p);
    });
    await say('p1_password', async () => {
      await type(p, p.locator('#password'), NADIA.pw, 45);
      await type(p, p.locator('#confirm'), NADIA.pw, 45);
      await click(p, p.getByRole('button', { name: 'Save password' }));
      await p.waitForURL(/\/onboarding$/, { timeout: 20_000 });
      await ready(p);
    });
    await say('p1_language', async () => {
      await moveTo(p, p.getByRole('button', { name: '中文' }));
      await sleep(600);
      await click(p, p.getByRole('button', { name: 'English' }));
    });
    await say('p1_size', async () => {
      await click(p, p.getByRole('radio', { name: '130%' }));
      await sleep(1200);
      await click(p, p.getByRole('radio', { name: '115%' }));
      await sleep(900);
      await click(p, p.getByRole('button', { name: 'Continue' }));
    });
    await say('p1_slides', async () => {
      for (let i = 0; i < 4; i++) {
        await sleep(i === 0 ? 2500 : 3200);
        await click(p, p.getByRole('button', { name: 'Continue' }));
      }
    });
    await say('p1_role', async () => {
      await moveTo(p, p.getByText(/You are joining Tend as/));
      await sleep(1200);
      await click(p, p.getByRole('button', { name: 'Yes, that’s me' }));
    });
    await say('p1_notice', async () => {
      await moveTo(p, p.getByRole('button', { name: 'Start using Tend' }));
      await sleep(1800);
      await click(p, p.getByLabel('I have read how Tend uses AI and my data.'));
      await click(p, p.getByRole('button', { name: 'Start using Tend' }));
      await p.waitForURL(/\/growth\/needs-analysis$/, { timeout: 20_000 });
      await ready(p);
    });
    await say('p1_landed');
    await say('p1_tour', async () => {
      await click(p, nav(p, 'Home'));
      await p.waitForURL(/\/home$/);
      const dlg = p.getByRole('dialog').filter({ hasText: /Tour ·/ });
      await dlg.waitFor({ timeout: 20_000 });
      for (let i = 0; i < 4; i++) {
        await sleep(2300);
        await click(p, dlg.getByRole('button', { name: 'Next' }));
      }
      await sleep(1800);
      await click(p, dlg.getByRole('button', { name: 'Got it' }));
    });
    await say('p1_help', async () => {
      await click(p, p.getByRole('link', { name: 'Help' }).first());
      await p.waitForURL(/\/help$/);
      await ready(p);
      await click(p, p.getByRole('button', { name: 'How do I save my plan as a PDF?' }));
      await p.getByRole('region', { name: 'From the user guide' }).waitFor();
      await moveTo(p, p.getByRole('link', { name: 'Go there' }).first());
    });
    await say('p1_tamil', async () => {
      await click(p, p.getByRole('link', { name: 'Preferences' }).first());
      await p.waitForURL(/\/preferences$/);
      await ready(p);
      await click(p, p.getByRole('button', { name: 'தமிழ்' }));
      await click(p, p.getByRole('button', { name: 'Save preferences' }));
      await p.waitForURL(/\/ta\/preferences$/, { timeout: 20_000 });
      await ready(p);
      await sleep(1500);
      await click(p, p.getByRole('navigation', { name: 'முதன்மை வழிசெலுத்தல்' }).first().getByRole('link', { name: 'முகப்பு', exact: true }));
      await p.waitForURL(/\/ta\/home$/);
      await ready(p);
    });
    await say('p1_back', async () => {
      await click(p, p.getByRole('link', { name: 'விருப்பங்கள்' }).first());
      await p.waitForURL(/\/ta\/preferences$/);
      await ready(p);
      await click(p, p.getByRole('button', { name: 'English' }));
      await click(p, p.getByRole('button', { name: 'விருப்பங்களைச் சேமி' }));
      await p.waitForURL(/localhost:3100\/preferences$/, { timeout: 20_000 });
      await ready(p);
    });
    shotEnd();
    await endSeg('p1');
  }

  // Part 2 ─ Needs analysis and a plan made together
  card('c2');
  {
    const p = await seg('p2');
    await p.goto(`${BASE}/login`);
    await ready(p);
    await passwordSignIn(p, NADIA.email, NADIA.pw, false);
    await p.waitForURL(/\/home$/, { timeout: 30_000 });
    await ready(p);
    shotStart('full', ['p2']);
    const progress = p.getByText(/^\d+ \/ \d+$/);
    const card1 = p.locator('section.tend-card');
    await say('p2_lna', async () => {
      await click(p, nav(p, 'My Growth'));
      await p.waitForURL(/\/growth$/);
      await ready(p);
      await click(p, p.getByRole('main').getByRole('link', { name: /Start my needs analysis|Continue/ }).first());
      await p.waitForURL(/needs-analysis$/);
      await ready(p);
      await sleep(1500);
      await click(p, card1.getByRole('radio').nth(1));
    });
    await say('p2_adaptive', async () => {
      // match the self-rating to the level just chosen in the scenario, so the area's 2nd scenario is skipped
      const nadia = await uid(NADIA.name);
      const { data: att } = await db.from('lna_attempt').select('id').eq('educator_id', nadia).order('started_at', { ascending: false }).limit(1).single();
      const { data: ans } = await db.from('lna_answer').select('answer').eq('attempt_id', att.id).like('question_id', 'sc-%').limit(1).single();
      await moveTo(p, progress);
      await sleep(1200);
      await click(p, card1.getByRole('radio', { name: new RegExp(`^Level ${ans.answer.level}`) }));
      await p.getByText(/^\d+ \/ 31$/).waitFor({ timeout: 15_000 });
      await moveTo(p, progress);
    });
    await say('p2_rest', async () => {
      const snap = p.getByRole('button', { name: /See my Growth Snapshot/ });
      const done = async () => (await snap.count()) > 0 && (await snap.isEnabled());
      for (let g = 0; g < 40 && !(await done()); g++) {
        const before = await progress.textContent();
        await click(p, card1.getByRole('radio').first());
        for (let w = 0; w < 30; w++) {
          if ((await progress.textContent()) !== before || (await done())) break;
          await sleep(200);
        }
      }
    });
    await say('p2_snapshot', async () => {
      await click(p, p.getByRole('button', { name: /See my Growth Snapshot/ }));
      await p.waitForURL(/\/growth\/snapshot$/, { timeout: 30_000 });
      await ready(p);
      await wheel(p, 500);
      await sleep(1500);
      await click(p, p.getByRole('radio', { name: 'Yes', exact: true }));
    });
    await say('p2_shape', async () => {
      await click(p, p.getByRole('link', { name: /Shape my plan/ }));
      await p.waitForURL(/\/growth$/);
      await ready(p);
    });
    shotEnd();
    await endSeg('p2');

    // Nadia and Sandra open the same draft side by side (setup, then a split screen)
    const n = await seg('p2n', { size: SPLIT });
    await n.goto(`${BASE}/login`);
    await ready(n);
    await passwordSignIn(n, NADIA.email, NADIA.pw, false);
    await n.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 30_000 });
    await n.goto(`${BASE}/growth`);
    await ready(n);
    const s = await seg('p2r', { size: SPLIT });
    await persona(s, 'Sandra Tan');
    await s.goto(`${BASE}/educators/${await uid(NADIA.name)}`);
    await ready(s);
    await s.locator('ol > li.tend-card').first().waitFor();
    shotStart('split', ['p2n', 'p2r']);
    const mine = n.locator('ol > li.tend-card').first();
    const theirs = s.locator('ol > li.tend-card').first();
    await say('p2_split', async () => {
      await n.getByRole('status').filter({ hasText: 'also has this plan open' }).waitFor({ timeout: 20_000 });
      await s.getByRole('status').filter({ hasText: 'also has this plan open' }).waitFor({ timeout: 20_000 });
      await moveTo(s, s.getByRole('status').filter({ hasText: 'also has this plan open' }));
    });
    await say('p2_change', async () => {
      const l3 = theirs.getByRole('radiogroup').nth(1).getByRole('radio', { name: /Level 3/ });
      const level = (await l3.getAttribute('aria-checked')) === 'true' ? 2 : 3;
      await click(s, theirs.getByRole('radiogroup').nth(1).getByRole('radio', { name: new RegExp(`Level ${level}`) }));
      await mine.getByRole('radiogroup').nth(1).getByRole('radio', { name: new RegExp(`Level ${level}`) }).and(n.locator('[aria-checked="true"]')).waitFor({ timeout: 20_000 });
    });
    await say('p2_action', async () => {
      await type(n, mine.getByLabel(/New action for/), 'Watch Farah’s story time for 15 minutes', 45);
      await click(n, mine.getByRole('button', { name: 'Add', exact: true }));
      await s.getByText('Watch Farah’s story time for 15 minutes').waitFor({ timeout: 20_000 });
      await moveTo(s, s.getByText('Watch Farah’s story time for 15 minutes'));
    });
    await say('p2_confirm', async () => {
      await click(n, n.getByRole('button', { name: 'Confirm this plan' }));
      await sleep(1500);
      await click(s, s.getByRole('button', { name: 'Confirm this plan' }));
      await sleep(2500);
    });
    shotEnd();
    await endSeg('p2n');
    await endSeg('p2r');
  }

  // Part 3 ─ A Centre Leader's day
  card('c3');
  // setup (not filmed): two catalogue courses on Punggol plans, so the Centre PD plan has rows to show
  {
    const { data: acts } = await db.from('pd_activity').select('id, title').not('hours', 'is', null).limit(2);
    for (const [k, who] of ['Aisha binte Rahman', 'Ravi Kumar'].entries()) {
      const { data: g } = await db.from('idp_goal').select('id, org_id, idp:idp_id!inner(educator_id, status)').eq('idp.educator_id', await uid(who)).eq('idp.status', 'active').limit(1).single();
      if (g && acts?.[k]) await db.from('idp_action').insert({ org_id: g.org_id, idp_goal_id: g.id, description: acts[k].title, source: 'pathway', status: 'open', pd_activity_id: acts[k].id });
    }
  }
  // setup (not filmed): Aisha chooses her focus for the story time
  {
    const ctx = await browser.newContext({ viewport: DESKTOP });
    const a = await ctx.newPage();
    await persona(a, 'Aisha binte Rahman');
    await a.getByRole('link', { name: /Choose what I’d like feedback on|Change my focus/ }).first().click();
    await ready(a);
    const boxes = a.locator('label.tend-card');
    if (!(await boxes.nth(0).locator('input').isChecked())) await boxes.nth(0).click();
    await a.getByRole('button', { name: 'Save my focus' }).click();
    await a.waitForURL(/\/home$/);
    await ctx.close();
  }
  const aisha = await uid('Aisha binte Rahman');
  const { data: story } = await db.from('observation').select('id, class:class_id(name)').eq('educator_id', aisha).eq('status', 'scheduled').ilike('title', '%story%').limit(1).single();
  const className = story.class?.name;
  {
    const p = await seg('p3');
    await persona(p, 'Sandra Tan');
    shotStart('full', ['p3']);
    await say('p3_settings', async () => {
      await click(p, nav(p, 'Settings'));
      await p.waitForURL(/\/settings$/);
      await ready(p);
      await moveTo(p, p.getByRole('region', { name: 'Parental consent on file' }));
      if (className) await click(p, p.getByRole('switch', { name: `Classroom audio consent for ${className}` }));
      await sleep(800);
      await click(p, p.getByRole('switch', { name: 'Agape TRUE values lens' }));
      await sleep(800);
      await moveTo(p, p.getByRole('switch', { name: /Delete raw audio/ }));
    });
    await say('p3_today', async () => {
      await click(p, nav(p, 'Today'));
      await p.waitForURL(/\/today$/);
      await ready(p);
      const rows = p.getByRole('region', { name: /Needs you/ }).getByRole('link');
      const n = Math.min(await rows.count(), 5);
      for (let i = 0; i < n; i++) {
        await moveTo(p, rows.nth(i));
        await sleep(700);
      }
    });
    await say('p3_practice', async () => {
      await click(p, nav(p, 'Observe'));
      await p.waitForURL(/\/observe$/);
      await ready(p);
      await click(p, p.getByRole('link', { name: /Practise first/ }));
      await p.waitForURL(/\/practice$/);
      await ready(p);
      await click(p, p.getByRole('button', { name: 'Play the sample dictation' }));
      await sleep(1500);
      await click(p, p.getByRole('button', { name: 'End and see the draft' }));
    });
    await say('p3_practice_end', async () => {
      await p.getByRole('heading', { name: 'The draft' }).waitFor({ timeout: 30_000 });
      await sleep(800);
      await wheel(p, 700, 16);
      await sleep(1200);
      await wheel(p, -700, 16);
    });
    shotEnd();

    // the capture, on a phone
    const m = await seg('p3m', { phone: true });
    await persona(m, 'Sandra Tan');
    await m.goto(`${BASE}/observe/${story.id}`);
    await ready(m);
    shotStart('phone', ['p3m']);
    await say('p3m_open', async () => {
      await moveTo(m, m.getByLabel('Pre-brief'));
      await sleep(800);
      await wheel(m, 200);
    });
    await say('p3m_start', async () => {
      await click(m, m.getByRole('button', { name: 'Start observation' }));
      await m.getByRole('button', { name: 'End observation' }).waitFor();
    });
    await say('p3m_dictation', async () => {
      await click(m, m.getByRole('button', { name: /Play demo dictation/ }));
      await m.getByLabel('Live transcript').getByText(/bear is hiding/).waitFor({ timeout: 20_000 });
    });
    await say('p3m_note', async () => {
      await type(m, m.getByLabel('Note', { exact: true }), 'Waits five seconds after asking why', 45);
      await click(m, m.getByRole('button', { name: 'Add note' }));
      await click(m, m.getByRole('button', { name: 'Mark a moment' }));
    });
    await say('p3m_photo', async () => {
      await moveTo(m, m.getByLabel(/Add photo/));
      await m.locator('input[type=file][accept="image/*"]').setInputFiles(path.join(FIX, 'face.jpg'));
      await m.getByText(/blurred/i).first().waitFor({ timeout: 30_000 });
    });
    await say('p3m_video', async () => {
      await moveTo(m, m.getByLabel(/Add a short video/));
      await m.locator('input[type=file][accept="video/*"]').setInputFiles(path.join(SCRATCH, 'clip.webm'));
      await m.getByText(/Video saved, faces blurred|Video · /).first().waitFor({ timeout: 60_000 });
    });
    await say('p3m_room', async () => {
      const room = m.getByRole('radio', { name: 'Room audio' });
      if (await room.count()) {
        await click(m, room);
        await sleep(1500);
        await moveTo(m, m.getByRole('button', { name: 'Record room audio' }));
        await sleep(1200);
        await click(m, m.getByRole('radio', { name: 'My dictation' }));
      }
    });
    await say('p3m_offline', async () => {
      await segs.p3m.ctx.setOffline(true);
      await sleep(600);
      await type(m, m.getByLabel('Note', { exact: true }), 'Child A counts the bears aloud', 45);
      await click(m, m.getByRole('button', { name: 'Add note' }));
      await m.getByText(/waiting to sync/).waitFor({ timeout: 15_000 });
      await moveTo(m, m.getByText(/waiting to sync/));
    });
    await say('p3m_online', async () => {
      await segs.p3m.ctx.setOffline(false);
      await m.evaluate(() => window.dispatchEvent(new Event('online')));
      await m.getByText('All saved').waitFor({ timeout: 30_000 });
      await moveTo(m, m.getByText('All saved'));
    });
    await say('p3m_end', async () => {
      await click(m, m.getByRole('button', { name: 'End observation' }));
      await m.waitForURL(/\/reviews\//, { timeout: 60_000 });
      await m.getByRole('heading', { name: /Growth notes for Aisha/ }).waitFor({ timeout: 90_000 });
    });
    shotEnd();
    await endSeg('p3m');

    shotStart('full', ['p3']);
    await say('p3_review', async () => {
      await click(p, nav(p, 'Reviews'));
      await p.waitForURL(/\/reviews$/);
      await ready(p);
      await click(p, p.getByRole('main').getByRole('link').filter({ hasText: 'Aisha binte Rahman' }).first());
      await p.getByRole('heading', { name: /Growth notes for Aisha/ }).waitFor({ timeout: 60_000 });
      await ready(p);
      const chips = p.getByText('Agape TRUE values').first();
      if (await chips.count()) await glide(p, chips);
      await sleep(1500);
      await wheel(p, 400);
    });
    await say('p3_shortcuts', async () => {
      await p.mouse.move(700, 120, { steps: 10 });
      await p.mouse.click(700, 120);
      await p.keyboard.press('?');
      await p.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor();
      await sleep(3000);
      await p.keyboard.press('Escape');
      await sleep(800);
      await p.keyboard.press('a');
      const dlg = p.getByRole('dialog', { name: /Share these growth notes/ });
      if (await dlg.waitFor({ timeout: 4000 }).then(() => true, () => false)) {
        await sleep(1500);
        await click(p, dlg.getByRole('button', { name: /Approve & share/ }));
      } else {
        await click(p, p.getByRole('button', { name: /Approve & share with Aisha/ }));
      }
    });
    await say('p3_shared', async () => {
      await p.getByRole('heading', { name: 'Shared growth notes' }).waitFor({ timeout: 30_000 });
      await moveTo(p, p.getByRole('heading', { name: 'Shared growth notes' }));
    });
    await say('p3_insights', async () => {
      await click(p, nav(p, 'Centre Insights'));
      await p.waitForURL(/\/insights$/);
      await ready(p);
      await sleep(1200);
      await glide(p, p.getByRole('heading', { name: /Centre PD plan/ }));
      await sleep(1500);
      await wheel(p, 350);
    });
    await say('p3_metrics', async () => {
      await click(p, nav(p, 'Metrics'));
      await p.waitForURL(/\/metrics$/);
      await ready(p);
      await glide(p, p.getByLabel('Adoption detail'));
      await moveTo(p, p.getByLabel('Adoption detail'));
    });
    shotEnd();
    await endSeg('p3');
  }

  // Part 4 ─ Aisha
  card('c4');
  // setup (not filmed): a coaching card from a few days ago that she has not tried yet → the daily nudge job
  {
    const { data: card } = await db.from('coaching_card').select('id, observation_id').eq('educator_id', aisha).eq('status', 'approved').order('created_at').limit(1).single();
    await db.from('observation').update({ shared_at: new Date(Date.now() - 5 * 86_400_000).toISOString() }).eq('id', card.observation_id);
    await db.from('strategy_attempt').delete().eq('coaching_card_id', card.id);
    await db.from('notification').delete().eq('user_id', aisha).eq('kind', 'nudge');
    await fetch(`${BASE}/api/cron/nudges`, { headers: { Authorization: 'Bearer e2e-cron-secret' } });
  }
  {
    const p = await seg('p4');
    await persona(p, 'Aisha binte Rahman');
    shotStart('full', ['p4']);
    await say('p4_nudge', async () => {
      const nudge = p.getByRole('region', { name: /Did you get to try/ });
      await moveTo(p, nudge);
      await sleep(2500);
      await click(p, nudge.getByRole('button', { name: 'Not yet' }));
    });
    await say('p4_notes', async () => {
      await click(p, p.getByRole('link', { name: /New growth notes · K1 story time/ }).first());
      await p.getByRole('heading', { name: /how do you think it went/ }).waitFor();
      await ready(p);
      await click(p, p.getByRole('button', { name: 'Speak instead of typing (up to 30 seconds)' }));
      await sleep(2800);
      await click(p, p.getByRole('button', { name: 'Stop recording' }));
      const box = p.getByLabel('Your reflection');
      await p.waitForFunction(() => (document.querySelector('textarea[aria-label="Your reflection"]')?.value ?? '').length > 5, null, { timeout: 15_000 });
      await click(p, box);
      await p.keyboard.press('End');
      await box.pressSequentially(' Next time I will wait longer.', { delay: 50 });
      await click(p, p.getByRole('button', { name: /Save reflection and read my notes/ }));
    });
    await say('p4_read', async () => {
      await p.getByText(/Drafted with AI · reviewed by/).waitFor({ timeout: 20_000 });
      await ready(p);
      await wheel(p, 350);
      const grow = p.getByRole('article', { name: 'Grow' }).first();
      if (await grow.count()) await click(p, grow.getByRole('button', { name: 'I agree' }));
      await glide(p, p.getByRole('button', { name: 'Helpful', exact: true }));
      await click(p, p.getByRole('button', { name: 'Helpful', exact: true }));
    });
    await say('p4_coach', async () => {
      await click(p, nav(p, 'Coach'));
      await p.waitForURL(/\/coach$/);
      await ready(p);
      await click(p, p.getByRole('button', { name: 'Speak instead of typing (up to 60 seconds)' }));
      await sleep(2800);
      await click(p, p.getByRole('button', { name: 'Stop recording' }));
      await p.waitForFunction(() => (document.querySelector('textarea[aria-label="Message to Coach"]')?.value ?? '').length > 5, null, { timeout: 15_000 });
      await sleep(1200);
      await click(p, p.getByRole('button', { name: 'Send' }));
      await p.getByText('Thinking').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
      await sleep(1500);
    });
    await say('p4_summary', async () => {
      await click(p, nav(p, 'My Growth'));
      await p.waitForURL(/\/growth$/);
      await ready(p);
      await sleep(1000);
      await click(p, p.getByRole('link', { name: /Development summary/ }));
      await p.waitForURL(/\/growth\/summary$/);
      await ready(p);
      await wheel(p, 500);
      await sleep(800);
      await wheel(p, -500);
      await click(p, p.getByRole('switch', { name: 'Share this summary with my Centre Leader' }));
    });
    await say('p4_data', async () => {
      await click(p, p.getByRole('link', { name: 'Preferences' }).first());
      await p.waitForURL(/\/preferences$/);
      await ready(p);
      await glide(p, p.getByRole('heading', { name: 'Who accessed your records' }));
      await sleep(1000);
      await glide(p, p.getByRole('heading', { name: 'Your data' }));
      await click(p, p.getByRole('link', { name: 'Download my data' }));
      await type(p, p.getByLabel('Ask for a correction'), 'My class is listed as K1 Sunflower, but I moved to K1 Rainbow.', 35);
      await click(p, p.getByRole('button', { name: 'Send request' }));
    });
    shotEnd();
    await endSeg('p4');
  }
  {
    const p = await seg('p4s');
    await persona(p, 'Sandra Tan');
    await p.goto(`${BASE}/educators/${aisha}`);
    await ready(p);
    shotStart('full', ['p4s']);
    await say('p4_sandra', async () => {
      const themes = p.getByRole('region', { name: /Coach themes/ });
      await glide(p, themes);
      await click(p, themes.getByRole('button', { name: 'Conversation details' }));
      const open = themes.getByRole('button', { name: 'Open' }).first();
      if (await open.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
        await click(p, open);
        const dlg = p.getByRole('dialog', { name: 'Open this conversation?' });
        await dlg.waitFor();
        await sleep(2500);
        await click(p, dlg.getByRole('button', { name: 'Open and log it' }));
        await sleep(1500);
      }
    });
    await say('p4_sandra_summary', async () => {
      await glide(p, p.getByRole('link', { name: 'Development summary' }));
      await click(p, p.getByRole('link', { name: 'Development summary' }));
      await p.waitForURL(/\/summary$/);
      await ready(p);
      await wheel(p, 300);
    });
    shotEnd();
    await endSeg('p4s');
  }
  {
    const p = await seg('p4r');
    await persona(p, 'Ravi Kumar');
    await p.goto(`${BASE}/growth`);
    await ready(p);
    shotStart('full', ['p4r']);
    await say('p4_history', async () => {
      await click(p, p.getByRole('button', { name: 'Revise plan' }));
      const g = p.locator('ol > li.tend-card').first();
      await g.waitFor({ timeout: 30_000 });
      await click(p, g.getByRole('radiogroup').nth(1).getByRole('radio', { name: /Level 3/ }));
      await click(p, p.getByRole('button', { name: 'Confirm this plan' }));
      await sleep(1500);
      const h = p.getByRole('region', { name: /Plan history/ });
      await glide(p, h);
      await click(p, h.locator('summary').filter({ hasText: 'Version 2' }));
      await sleep(2500);
      await click(p, h.locator('summary').filter({ hasText: 'Version 1' }));
      await sleep(1500);
    });
    shotEnd();
    await endSeg('p4r');
  }

  // Part 5 ─ Mentors
  card('c5');
  const MO = { name: 'Mo Lim', email: 'mo.lim@agape.example', pw: 'Mentors listen first 9' };
  {
    const p = await seg('p5');
    await persona(p, 'Agape IT Admin');
    shotStart('full', ['p5']);
    await say('p5_create', async () => {
      await type(p, p.getByLabel('Full name'), MO.name);
      await type(p, p.getByLabel('Work email'), MO.email, 35);
      await pick(p, p.getByLabel('Role'), 'Mentor');
      await pick(p, p.getByLabel('Centre'), 'Punggol');
      await click(p, p.getByRole('button', { name: 'Create account' }));
      await p.getByLabel('Temporary password').waitFor({ timeout: 20_000 });
      MO.temp = (await p.getByLabel('Temporary password').textContent()).trim();
      await sleep(1200);
      await click(p, p.getByRole('button', { name: 'Done' }));
    });
    shotEnd();
    await endSeg('p5');
  }
  {
    const p = await seg('p5s');
    await persona(p, 'Sandra Tan');
    await p.goto(`${BASE}/settings`);
    await ready(p);
    shotStart('full', ['p5s']);
    await say('p5_rule', async () => {
      const grp = p.getByRole('group', { name: `${MO.name} may observe` });
      await glide(p, grp);
      await click(p, grp.getByLabel('Ravi Kumar'));
      await sleep(1200);
    });
    shotEnd();
    await endSeg('p5s');
  }
  {
    const p = await seg('p5m');
    await p.goto(`${BASE}/login`);
    await ready(p);
    shotStart('full', ['p5m']);
    await say('p5_mentor', async () => {
      await passwordSignIn(p, MO.email, MO.temp);
      await p.waitForURL(/\/change-password$/, { timeout: 20_000 });
      await ready(p);
      await type(p, p.locator('#password'), MO.pw, 30);
      await type(p, p.locator('#confirm'), MO.pw, 30);
      await click(p, p.getByRole('button', { name: 'Save password' }));
      await p.waitForURL(/\/onboarding$/, { timeout: 20_000 });
      await ready(p);
      await click(p, p.getByRole('button', { name: 'English' }));
      await click(p, p.getByRole('button', { name: 'Continue' }));
      await click(p, p.getByRole('button', { name: 'Skip intro' }));
      await click(p, p.getByRole('button', { name: 'Yes, that’s me' }));
      await click(p, p.getByLabel('I have read how Tend uses AI and my data.'));
      await click(p, p.getByRole('button', { name: 'Start using Tend' }));
      await p.waitForURL(/\/observe$/, { timeout: 20_000 });
      await ready(p);
    });
    await say('p5_view', async () => {
      await moveTo(p, nav(p, 'Observe'));
      await sleep(900);
      await moveTo(p, nav(p, 'Settings'));
      await sleep(900);
      await pick(p, p.getByLabel('Educator'), 'Ravi Kumar');
      await sleep(1500);
    });
    shotEnd();
    await endSeg('p5m');
  }

  // Part 6 ─ HQ and admin
  card('c6');
  {
    const p = await seg('p6d');
    await persona(p, 'Daniel Koh');
    shotStart('full', ['p6d']);
    await say('p6_champions', async () => {
      await click(p, nav(p, 'Onboarding'));
      await p.waitForURL(/\/onboarding-progress$/);
      await ready(p);
      const rows = p.getByRole('rowheader');
      for (let i = 0; i < (await rows.count()); i++) {
        await moveTo(p, rows.nth(i));
        await sleep(800);
      }
    });
    shotEnd();
    await endSeg('p6d');
  }
  {
    const p = await seg('p6a');
    await persona(p, 'Agape IT Admin');
    shotStart('full', ['p6a']);
    await say('p6_framework', async () => {
      await click(p, nav(p, 'Framework Registry'));
      await p.waitForURL(/\/registry/);
      await ready(p);
      await click(p, p.getByRole('link', { name: 'Upload a new version' }));
      await p.waitForURL(/\/registry\/update$/);
      await ready(p);
      await click(p, p.getByRole('button', { name: /Try a sample update of Agape TRUE values/ }));
      await p.getByRole('heading', { name: /What changed in/ }).waitFor({ timeout: 30_000 });
      await glide(p, p.getByRole('heading', { name: /What changed in/ }));
    });
    await say('p6_map', async () => {
      await glide(p, p.getByRole('heading', { name: /Re-map removed indicators/ }));
      await sleep(1200);
      await glide(p, p.getByRole('heading', { name: /Approve and activate/ }));
    });
    await say('p6_activate', async () => {
      await click(p, p.getByLabel(/I have checked the changes/));
      await click(p, p.getByRole('button', { name: /^Activate version/ }));
      await p.waitForURL(/\/registry$/, { timeout: 30_000 });
      await ready(p);
    });
    await say('p6_correction', async () => {
      await click(p, nav(p, 'Admin'));
      await p.waitForURL(/\/admin$/);
      await ready(p);
      const box = p.getByRole('region', { name: /Correction requests/ });
      await glide(p, box);
      await type(p, box.getByLabel(/Answer to Aisha/), 'Updated your class to K1 Rainbow.', 40);
      await click(p, box.getByRole('button', { name: 'Corrected' }));
    });
    shotEnd();
    await endSeg('p6a');
  }
  {
    const p = await seg('p6f');
    await persona(p, 'Farah Ismail');
    shotStart('full', ['p6f']);
    let secret = '';
    let lastStep = -1;
    await say('p6_mfa', async () => {
      await click(p, p.getByRole('link', { name: 'Preferences' }).first());
      await p.waitForURL(/\/preferences$/);
      await ready(p);
      await glide(p, p.getByRole('heading', { name: 'Two-step sign-in' }));
      await click(p, p.getByRole('link', { name: 'Set up two-step sign-in' }));
      await p.getByLabel('Setup key').waitFor({ timeout: 20_000 });
      secret = (await p.getByLabel('Setup key').textContent()).trim();
      await moveTo(p, p.getByRole('img', { name: /QR code/ }));
      await sleep(1500);
      lastStep = Math.floor(Date.now() / 30_000);
      await type(p, p.getByLabel('6-digit code from the app'), totp(secret), 120);
      await click(p, p.getByRole('button', { name: 'Turn on' }));
      await p.waitForURL(/\/preferences$/, { timeout: 20_000 });
      await ready(p);
      await glide(p, p.getByRole('heading', { name: 'Two-step sign-in' }));
    });
    // cut: wait off camera for the authenticator's next code, as a person would glance at their phone
    shotEnd();
    while (Math.floor(Date.now() / 30_000) === lastStep) await sleep(500);
    shotStart('full', ['p6f']);
    await say('p6_mfa_signin', async () => {
      await click(p, p.getByRole('button', { name: 'Sign out' }).first());
      await p.waitForURL(/\/login/);
      await ready(p);
      await click(p, p.getByRole('button', { name: /Farah Ismail/ }));
      await p.waitForURL(/\/mfa/, { timeout: 20_000 });
      await ready(p);
      await type(p, p.getByLabel('6-digit code from the app'), totp(secret), 120);
      await click(p, p.getByRole('button', { name: 'Continue' }));
      await p.waitForURL(/\/home$/, { timeout: 20_000 });
      await ready(p);
    });
    shotEnd();
    await endSeg('p6f');
  }
  card('c7');

  await browser.close();
  fs.writeFileSync(path.join(SCRATCH, 'timeline.json'), JSON.stringify({ shots, cues, segs: Object.fromEntries(Object.entries(segs).map(([k, v]) => [k, { video: v.video, t0: v.t0, phone: v.phone }])) }, null, 2));
  console.log('recorded', shots.length, 'shots,', cues.length, 'cues');
}

main().catch(async (e) => {
  console.error('RECORDING FAILED:', e);
  fs.writeFileSync(path.join(SCRATCH, 'timeline.partial.json'), JSON.stringify({ shots, cues, segs: Object.fromEntries(Object.entries(segs).map(([k, v]) => [k, { t0: v.t0 }])) }, null, 2));
  for (const s of Object.values(segs)) await s.page?.screenshot({ path: path.join(SCRATCH, `fail-${Date.now()}.png`) }).catch(() => {});
  process.exit(1);
});
