import { expect, test } from './fixtures';
import { axe, signInAs } from './helpers';

// Chromium's fake microphone; /api/stt returns a fixed sentence (STT_FAKE, DEMO_MODE only).
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }, permissions: ['microphone'] });

test.describe('Voice input (PRD M5 "text or voice")', () => {
  test('Coach: speak a question, check the words, then send @mobile', async ({ page }) => {
    await signInAs(page, 'aisha');
    await page.goto('/coach');
    const speak = page.getByRole('button', { name: 'Speak instead of typing (up to 60 seconds)' });
    await speak.click();
    await expect(speak).toHaveCount(0); // now a stop button
    await expect(page.getByRole('button', { name: 'Stop recording' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/Recording… \d+ of 60 s/)).toBeVisible();
    await page.waitForTimeout(1_500);
    await page.getByRole('button', { name: 'Stop recording' }).click();
    const box = page.getByLabel('Message to Coach');
    await expect(box).toHaveValue(/open questions/, { timeout: 15_000 }); // not sent yet: she checks it first
    await axe(page);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByRole('region', { name: /conversation/i })).toContainText('I tried more open questions today');
  });

  test('the transcription endpoint refuses signed-out requests', async ({ request }) => {
    const res = await request.post('/api/stt', { multipart: { audio: { name: 'a.webm', mimeType: 'audio/webm', buffer: Buffer.from('x') } } });
    expect(res.status()).toBe(401);
  });
});
