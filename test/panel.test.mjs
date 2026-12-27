import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
const between = (a, b) => html.slice(html.indexOf(a), html.indexOf(b));
const I18N = new Function('LANG', 'S', `${between('const I18N = {', 'let T = I18N')};return I18N`)('en', {});
const PAGES = new Function(`${html.match(/const PAGES = .*/)[0]};return PAGES`)();

test('both languages have the same texts', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${p}${k}.`) : [p + k])).sort();
  // The English panel shows the names of the scoring criteria as the profile has them.
  assert.deepEqual(keys(I18N.zh).filter((k) => !k.startsWith('dims.')), keys(I18N.en));
});

test('every page and tab has a name, and every tab has its section', () => {
  const tabs = Object.values(PAGES).flat();
  assert.deepEqual([...html.matchAll(/data-view="(\w+)"/g)].map((m) => m[1]).sort(), [...tabs].sort());
  for (const [page, list] of Object.entries(PAGES)) {
    assert.ok(I18N.en.nav[page], page);
    if (list.length > 1) for (const v of list) assert.ok(I18N.en.tab[v], v);
  }
});

test('labels and links in the markup lead somewhere', () => {
  for (const [, k] of html.matchAll(/data-t="(\w+)"/g)) assert.equal(typeof I18N.en[k], 'string', k);
  const known = [...Object.keys(PAGES), ...Object.values(PAGES).flat()];
  for (const [, v] of html.matchAll(/data-go="(\w+)"/g)) assert.ok(known.includes(v), v);
});
