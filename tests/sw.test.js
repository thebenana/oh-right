import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { Script } from 'node:vm';

// If sw.js has a typo or misses a file, phones silently stay on the old version.
test('sw.js runs and lists every app file', () => {
  const root = new URL('../', import.meta.url), listeners = {};
  const files = new Script(`${readFileSync(new URL('sw.js', root), 'utf8')}\nFILES;`).runInNewContext({ self: { addEventListener: (k, fn) => { listeners[k] = fn; } } });
  assert.ok(listeners.install && listeners.fetch && listeners.push);
  for (const f of files) assert.ok(existsSync(new URL(f, root)), f);
  for (const f of readdirSync(new URL('js/', root))) assert.ok(files.includes(`js/${f}`), f);
});
