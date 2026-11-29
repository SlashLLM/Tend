import { getRequestConfig } from 'next-intl/server';
import { isLocale, routing } from './routing';

type Tree = { [k: string]: string | Tree };

/** Missing strings fall back to English, key by key (Tamil is partly translated: see messages/ta.todo.json). */
function withFallback(base: Tree, over: Tree): Tree {
  const out: Tree = { ...base };
  for (const [k, v] of Object.entries(over)) {
    out[k] = typeof v === 'object' && v !== null && typeof base[k] === 'object' ? withFallback(base[k] as Tree, v) : v;
  }
  return out;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = isLocale(requested) ? requested : routing.defaultLocale;
  const messages = (await import(`../messages/${locale}.json`)).default as Tree;
  return {
    locale,
    timeZone: 'Asia/Singapore',
    messages: locale === 'en' ? messages : withFallback((await import('../messages/en.json')).default as Tree, messages),
  };
});
