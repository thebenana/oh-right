import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto';
import { dueItems, dueTodos, compose } from '../notify/due.js';
import { encrypt, vapidHeader } from '../notify/webpush.js';
import { main } from '../notify/send.js';

const b = (s) => Buffer.from(s, 'base64url');
test('encryption matches the worked example in RFC 8291', () => {
  const out = encrypt('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    { salt: b('DGv6ra1nlYgDCS1FRnbzlw'), privateKey: b('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

const keys = () => { const e = createECDH('prime256v1'); e.generateKeys(); return e; };
const secretOf = (e) => Buffer.concat([Buffer.alloc(32), e.getPrivateKey()]).subarray(-32).toString('base64url'); // Node drops leading zeros
test('the sender signature is valid', () => {
  const e = keys(), pub = e.getPublicKey();
  const h = vapidHeader('https://web.push.apple.com/abc', { publicKey: pub.toString('base64url'), privateKey: secretOf(e) }, 'https://example.com/');
  const [head, claims, sig] = /t=([^,]+)/.exec(h)[1].split('.');
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, b(sig)));
  assert.equal(JSON.parse(b(claims)).aud, 'https://web.push.apple.com');
});

const item = (text, due, who = 'sarah', more) => ({ text, personIds: [who], followUp: { due, done: false, ...more } });
const data = () => ({ version: 1,
  people: { sarah: { id: 'sarah', name: 'Sarah Test', nicknames: [], birthday: { month: 5, day: 2 } }, mike: { id: 'mike', name: 'Mike', nicknames: [] }, gone: { id: 'gone', deleted: true } },
  notes: {
    a: { id: 'a', text: 'x', items: [item('Sarah going to Portugal', '2026-05-01'), item('later', '2026-05-03')] },
    b: { id: 'b', text: 'x', items: [item('job interview', '2026-05-02', 'mike'), item('asked', '2026-05-01', 'mike', { done: true }), { text: 'hates cilantro', personIds: ['mike'], followUp: null }] },
    c: { id: 'c', text: 'x', items: [item('deleted person', '2026-05-01', 'gone')] }, d: { id: 'd', deleted: true },
  } });

test('only open, due follow-ups with a person count, and birthdays do not', () => {
  assert.deepEqual(dueItems(data(), '2026-05-02').map((x) => x.key), ['a:0:2026-05-01', 'b:0:2026-05-02']);
});
test('wording', () => {
  const due = dueItems(data(), '2026-05-02');
  assert.deepEqual(compose(due.slice(0, 1)), { title: 'Ask Sarah Test', body: 'Going to Portugal' });
  assert.deepEqual(compose(due), { title: '2 things to ask about', body: 'Sarah Test: Going to Portugal\nMike: Job interview' });
  assert.match(compose(Array.from({ length: 7 }, (_, i) => ({ who: `P${i}`, text: 'x'.repeat(300) }))).body, /and 3 more$/);
});

/** A pretend GitHub and a pretend phone that decrypts what it gets. */
function world(files) {
  const phone = keys(), server = keys(), auth = Buffer.alloc(16, 7), got = [], w = { files, got, status: 201 };
  files['push.json'] ??= { version: 1, appUrl: 'https://me.example/app/', vapid: { publicKey: server.getPublicKey().toString('base64url'), privateKey: secretOf(server) },
    devices: { d1: { endpoint: 'https://push.example/1', keys: { p256dh: phone.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } } } };
  globalThis.fetch = async (url, o = {}) => {
    if (url.startsWith('https://push.example/')) {
      if (w.status !== 201) return new Response('', { status: w.status });
      const m = Buffer.from(o.body), salt = m.subarray(0, 16), from = m.subarray(21, 86), body = m.subarray(86);
      const hk = (s, sa, i, n) => Buffer.from(hkdfSync('sha256', s, sa, i, n));
      const s = hk(phone.computeSecret(from), auth, Buffer.concat([Buffer.from('WebPush: info\0'), phone.getPublicKey(), from]), 32);
      const d = createDecipheriv('aes-128-gcm', hk(s, salt, 'Content-Encoding: aes128gcm\0', 16), hk(s, salt, 'Content-Encoding: nonce\0', 12));
      d.setAuthTag(body.subarray(-16));
      got.push(JSON.parse(Buffer.concat([d.update(body.subarray(0, -16)), d.final()]).subarray(0, -1)));
      return new Response(null, { status: 201 });
    }
    const name = url.split('/contents/')[1];
    if (o.method === 'PUT') { files[name] = JSON.parse(Buffer.from(JSON.parse(o.body).content, 'base64')); return Response.json({}); }
    if (!files[name]) return new Response('', { status: 404 });
    if (/raw/.test(o.headers.Accept)) return Response.json(files[name]);
    return Response.json({ sha: 's', content: Buffer.from(JSON.stringify(files[name])).toString('base64') });
  };
  return w;
}
const run = (more) => { const lines = []; return main({ repo: 'me/data', token: 'k', now: new Date(2026, 4, 2, 9), log: (l) => lines.push(l), ...more }).then(() => lines); };

test('sends once, stays quiet after, and "Later" sends again', async () => {
  const w = world({ 'data.json': data() });
  const lines = await run();
  assert.equal(w.got.length, 1);
  assert.equal(w.got[0].web_push, 8030);
  assert.equal(w.got[0].notification.navigate, 'https://me.example/app/');
  assert.doesNotMatch(lines.join(), /Sarah|Portugal/);
  await run();
  assert.equal(w.got.length, 1);
  w.files['data.json'].notes.a.items[0].followUp.due = '2026-05-16';
  await run({ now: new Date(2026, 4, 16, 9) });
  assert.equal(w.got.length, 2);
  assert.match(w.got[1].notification.body, /Portugal/);
});
test('a failed send is tried again', async () => {
  const w = world({ 'data.json': data() });
  w.status = 500;
  await assert.rejects(run(), /500/);
  assert.equal(w.files['sent.json'], undefined);
  w.status = 201;
  await run();
  assert.equal(w.got.length, 1);
});
test('an expired phone is removed and reported', async () => {
  const w = world({ 'data.json': data() });
  w.status = 410;
  await assert.rejects(run(), /Open Oh Right!/);
  assert.deepEqual(w.files['push.json'].devices, {});
  assert.equal(w.files['sent.json'], undefined);
  await run(); // then stays quiet
});
test('the test button sends without touching what was sent', async () => {
  const w = world({ 'data.json': data() });
  await run({ test: true });
  assert.match(w.got[0].notification.body, /working/);
  assert.equal(w.files['sent.json'], undefined);
});

const todo = (id, days, more) => ({ id, text: `Do ${id}`, days, doneOn: null, createdAt: 1, ...more });
const todos = () => ({ // 2026-05-02 is a Saturday
  stretch: todo('stretch', [0, 1, 2, 3, 4, 5, 6]), meds: todo('meds', [6], { createdAt: 2 }), work: todo('work', [1, 2, 3, 4, 5]),
  done: todo('done', [6], { doneOn: '2026-05-02' }), old: todo('old', [6], { doneOn: '2026-04-25', createdAt: 3 }), gone: { id: 'gone', deleted: true } });
test('todos count on their days unless checked off that day', () => {
  assert.deepEqual(dueTodos({ todos: todos() }, '2026-05-02').map((x) => x.todo), ['Do stretch', 'Do meds', 'Do old']);
  assert.deepEqual(dueTodos({ todos: todos() }, '2026-05-04').map((x) => x.todo), ['Do stretch', 'Do work']);
  assert.deepEqual(dueTodos({}, '2026-05-02'), []);
});
test('wording with todos', () => {
  const t = dueTodos({ todos: todos() }, '2026-05-02'), f = dueItems(data(), '2026-05-02');
  assert.deepEqual(compose(t), { title: 'To do today', body: 'Do stretch\nDo meds\nDo old' });
  assert.deepEqual(compose([...t, ...f]), { title: '3 to do, 2 to ask about', body: 'To do: Do stretch, Do meds, Do old\nAsk Sarah Test: Going to Portugal\nAsk Mike: Job interview' });
});
test('one notification a day covers both, and the next day sends todos again', async () => {
  const w = world({ 'data.json': { ...data(), todos: todos() } });
  const lines = await run();
  await run(); // the backup run
  assert.equal(w.got.length, 1);
  assert.match(w.got[0].notification.body, /Do meds[^]*Portugal/);
  assert.doesNotMatch(lines.join(), /meds/);
  await run({ now: new Date(2026, 4, 4, 9) });
  assert.equal(w.got.length, 2);
  assert.match(w.got[1].notification.body, /Do stretch, Do work/);
  assert.doesNotMatch(w.got[1].notification.body, /meds|Portugal/); // already sent, not repeated
  await run({ now: new Date(2026, 4, 5, 9) });
  assert.deepEqual(w.got[2].notification, { title: 'To do today', body: 'Do stretch\nDo work', navigate: 'https://me.example/app/' });
});

test('late backup runs stay quiet at night', async () => {
  for (const hour of [1, 6, 21]) {
    const w = world({ 'data.json': data() });
    await run({ now: new Date(2026, 4, 2, hour) });
    assert.equal(w.got.length, 0);
    assert.equal(w.files['sent.json'], undefined);
    await run({ test: true, now: new Date(2026, 4, 2, hour) });
    assert.equal(w.got.length, 1);
  }
});
test('knows an old job file from a new one', async () => {
  const { jobFile, jobState } = await import('../js/notify.js');
  assert.equal(jobState(null), 'missing');
  assert.equal(jobState("SEND_TEST: ${{ github.event_name == 'workflow_dispatch' }}"), 'old');
  assert.equal(jobState(jobFile('America/Denver')), 'ok');
});
