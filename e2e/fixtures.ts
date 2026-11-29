import { test as base, type Page } from '@playwright/test';

export { expect } from '@playwright/test';

/**
 * Every page waits, after goto/reload, until React has hydrated (<html data-hydrated>, set by
 * components/shell/hydration-mark.tsx). On the production server pages render so fast that a test
 * could type or click before the handlers exist; the keystrokes then never reach React state.
 * Pages without the marker (the offline page, Next's bare 404) just continue after a short wait.
 */
function waitForHydration(page: Page) {
  const wrap = (fn: 'goto' | 'reload') => {
    const original = page[fn].bind(page) as (...a: unknown[]) => Promise<unknown>;
    (page as unknown as Record<string, unknown>)[fn] = async (...args: unknown[]) => {
      const res = await original(...args);
      await page.locator('html[data-hydrated]').waitFor({ state: 'attached', timeout: 8_000 }).catch(() => {});
      return res;
    };
  };
  wrap('goto');
  wrap('reload');
}

export const test = base.extend<object, { hydrationAware: void }>({
  context: async ({ context }, provide) => {
    context.on('page', waitForHydration);
    await provide(context);
  },
  // Pages a test opens itself (browser.newPage / browser.newContext) get the same treatment.
  hydrationAware: [
    async ({ browser }, provide) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...a: Parameters<typeof newContext>) => {
        const c = await newContext(...a);
        c.on('page', waitForHydration);
        return c;
      };
      const newPage = browser.newPage.bind(browser);
      browser.newPage = async (...a: Parameters<typeof newPage>) => {
        const p = await newPage(...a);
        waitForHydration(p);
        return p;
      };
      await provide();
    },
    { scope: 'worker', auto: true },
  ],
});
