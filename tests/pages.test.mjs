import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the app links to the privacy page only when that page gets published', () => {
  const published = !read('public/privacy.html').includes('[[CONTACT') && !read('public/support.html').includes('[[CONTACT');
  assert.match(read('src/config.ts'), new RegExp(`POLICY_PUBLISHED = ${published};`));
});
