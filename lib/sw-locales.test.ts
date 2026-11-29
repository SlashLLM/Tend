import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

// Read from source: importing i18n/routing pulls in next-intl, which does not load in plain Node tests.
const routingSrc = fs.readFileSync(new URL('../i18n/routing.ts', import.meta.url), 'utf8');
const LOCALES = [...routingSrc.match(/LOCALES = \[([^\]]+)\]/)![1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
const DEFAULT = routingSrc.match(/defaultLocale: '([a-z]+)'/)![1];

describe('service worker', () => {
  it('caches capture pages for offline use in every locale', () => {
    const sw = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
    const line = sw.split('\n').find((l) => l.startsWith('const CAPTURE_PAGE = '));
    expect(line, 'CAPTURE_PAGE not found in public/sw.js').toBeTruthy();
    const source = line!.slice(line!.indexOf('/') + 1, line!.lastIndexOf('/'));
    const prefixes = source.slice(source.indexOf('(', source.indexOf('(') + 1) + 1, source.indexOf(')')).split('|').sort();
    expect(prefixes).toEqual(LOCALES.filter((l) => l !== DEFAULT).sort());
    const re = new RegExp(source);
    const id = '0c1d2e3f-0000-4000-8000-000000000000';
    for (const l of LOCALES) expect(re.test(l === DEFAULT ? `/observe/${id}` : `/${l}/observe/${id}`), l).toBe(true);
  });
});
