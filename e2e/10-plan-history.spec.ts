import { expect, test } from './fixtures';
import { axe, clickUntilUrl, signInAs } from './helpers';

/** PRD M3 "Co-edit and confirm: both confirm. Every version is saved" — and both can see them. */
test.describe.serial('Living IDP · version history', () => {
  test('Ravi revises his plan and raises a target; both confirm', async ({ page }) => {
    await signInAs(page, 'ravi');
    await page.goto('/growth');
    await expect(page.getByRole('region', { name: /Plan history/ })).toHaveCount(0); // one version: nothing to show yet
    await page.getByRole('button', { name: 'Revise plan' }).click();
    const firstGoal = page.locator('ol > li.tend-card').first();
    await expect(firstGoal).toBeVisible();
    await firstGoal.getByRole('radiogroup').nth(1).getByRole('radio', { name: /Level 3/ }).click();
    await page.getByRole('button', { name: 'Confirm this plan' }).click();
    await expect(page.getByRole('button', { name: 'You have confirmed' })).toBeVisible();

    await signInAs(page, 'sandra');
    await page.goto('/educators');
    await clickUntilUrl(page, page.getByRole('link', { name: /Ravi Kumar/ }), /\/educators\/[0-9a-f-]{36}$/);
    await page.getByRole('button', { name: 'Confirm this plan' }).click();
    const history = page.getByRole('region', { name: /Plan history/ });
    await expect(history).toBeVisible();
    await expect(history.getByText('Version 2')).toBeVisible();
    await history.getByText('Version 2').click(); // open the disclosure
    await expect(history).toContainText(/target moved from Level 2 to Level 3/);
    await expect(history).toContainText(/Sandra Tan confirmed it on/);
    await axe(page);
  });

  test('Ravi sees the same history from his side', async ({ page }) => {
    await signInAs(page, 'ravi');
    await page.goto('/growth');
    const history = page.getByRole('region', { name: /Plan history/ });
    await expect(history.getByText('Version 2')).toBeVisible();
    await expect(history.getByText('Version 1')).toBeVisible();
    await history.getByText('Version 1').click();
    await expect(history).toContainText('earlier');
    await expect(history).toContainText(/You confirmed it on/);
  });
});
