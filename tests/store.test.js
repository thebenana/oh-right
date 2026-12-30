import test from 'node:test';
import assert from 'node:assert/strict';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
const store = await import('../js/store.js');
const { sync, connect, getStatus } = await import('../js/sync.js');

const A = (over) => ({ version: 1, people: {}, notes: {}, ...over });
test('newer edit wins, deletes spread, order does not matter', () => {
  const a = A({ people: { x: { id: 'x', name: 'Old', updatedAt: 1 }, y: { id: 'y', name: 'Y', updatedAt: 1 } } });
  const b = A({ people: { x: { id: 'x', name: 'New', updatedAt: 2 }, y: { id: 'y', deleted: true, updatedAt: 3 } } });
  for (const m of [store.merge(a, b), store.merge(b, a)]) { assert.equal(m.people.x.name, 'New'); assert.ok(m.people.y.deleted); }
  assert.equal(store.serialize(store.merge(a, b)), store.serialize(store.merge(b, a)));
});

const gh = { private: true, file: null, puts: 0, conflict: 0 };
const json = (status, body) => new Response(JSON.stringify(body), { status });
globalThis.fetch = async (url, o = {}) => {
  if (!/contents/.test(url)) return json(200, { private: gh.private });
  if (o.method === 'PUT') {
    const b = JSON.parse(o.body);
    if (gh.conflict-- > 0 || b.sha !== gh.file?.sha) return json(409, {});
    gh.file = { sha: `s${++gh.puts}`, content: b.content };
    return json(200, {});
  }
  return gh.file ? json(200, { ...gh.file, encoding: 'base64', size: 9 }) : json(404, {});
};
const remote = () => JSON.parse(Buffer.from(gh.file.content, 'base64').toString());

test('a public repo is refused', async () => {
  gh.private = false;
  assert.equal(await connect('me/data', 'k'), false);
  assert.match(getStatus().message, /public/);
  assert.equal(gh.puts, 0);
  gh.private = true;
});
test('first sync uploads, second uploads nothing', async () => {
  store.put({ people: [{ id: 'p', name: 'José 🎂' }] });
  assert.equal(await connect('https://github.com/me/data.git', 'k'), true);
  assert.equal(remote().people.p.name, 'José 🎂');
  await sync();
  assert.equal(gh.puts, 1);
});
test('changes from another device are kept after a clash', async () => {
  const r = remote();
  r.people.q = { id: 'q', name: 'Other phone', updatedAt: 5 };
  gh.file = { sha: 'other', content: Buffer.from(JSON.stringify(r)).toString('base64') };
  gh.conflict = 1;
  store.put({ people: [{ id: 'z', name: 'This phone' }] });
  await sync();
  assert.equal(getStatus().state, 'ok');
  assert.deepEqual(Object.keys(remote().people).sort(), ['p', 'q', 'z']);
  assert.equal(store.person('q').name, 'Other phone');
});
test('an unreadable file is never overwritten', async () => {
  gh.file = { sha: 'bad', content: Buffer.from('{"hello":1}').toString('base64') };
  const puts = gh.puts;
  await sync();
  assert.equal(getStatus().state, 'error');
  assert.equal(gh.puts, puts);
});
test('todos sync, and data saved before they existed still works', async () => {
  const old = { version: 1, people: {}, notes: {} };
  assert.ok(store.isValid(old));
  assert.ok(!store.isValid({ ...old, todos: { t: { id: 't', text: 'no days' } } }));
  gh.file = { sha: 'old', content: Buffer.from(JSON.stringify(old)).toString('base64') };
  store.put({ todos: [{ id: 't', text: 'Stretch', days: [1], doneOn: null, createdAt: 1 }] });
  await sync();
  assert.equal(getStatus().state, 'ok');
  assert.equal(remote().todos.t.text, 'Stretch');
  store.mergeIn(old);
  assert.equal(store.todo('t').text, 'Stretch');
  store.remove('todos', ['t']);
  assert.deepEqual(store.todos(), []);
});
