import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../analytics.js', import.meta.url), 'utf8');

test('существующий тег настраивает GA4 и Google Ads без второго загрузчика', () => {
  const scripts = [];
  const window = { location: { hostname: 'avtoshkola.ge' } };
  const document = {
    createElement: () => ({}),
    head: { appendChild: script => scripts.push(script) },
    addEventListener() {},
  };
  runInNewContext(source, { window, document, Date });
  assert.equal(scripts.length, 1);
  const configs = Array.from(window.dataLayer, args => Array.from(args)).filter(args => args[0] === 'config');
  assert.deepEqual(configs.map(args => args[1]), ['G-ZC7378W9KE', 'AW-18571574935']);
});

test('на локальном хосте рекламный тег не загружается', () => {
  const scripts = [];
  const window = { location: { hostname: 'localhost' } };
  const document = { createElement: () => ({}), head: { appendChild: script => scripts.push(script) }, addEventListener() {} };
  runInNewContext(source, { window, document, Date });
  assert.equal(scripts.length, 0);
});
