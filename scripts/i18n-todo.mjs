// List the strings a partly translated locale still shows in English, for a translator.
// Usage: node scripts/i18n-todo.mjs ta   → writes messages/ta.todo.json ({ "key.path": "English text" })
import fs from 'node:fs';

const locale = process.argv[2] ?? 'ta';
const read = (l) => JSON.parse(fs.readFileSync(new URL(`../messages/${l}.json`, import.meta.url), 'utf8'));
const leaves = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[p + k, v]] : leaves(v, `${p}${k}.`)));
const done = new Set(leaves(read(locale)).map(([k]) => k));
const todo = Object.fromEntries(leaves(read('en')).filter(([k]) => !done.has(k)));
fs.writeFileSync(new URL(`../messages/${locale}.todo.json`, import.meta.url), JSON.stringify(todo, null, 2) + '\n');
console.log(`${locale}: ${done.size} translated, ${Object.keys(todo).length} still in English → messages/${locale}.todo.json`);
