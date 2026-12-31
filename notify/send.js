// Run by the daily job in the private data repo. Never prints names, notes or todos.
import { pathToFileURL } from 'node:url';
import { isValid } from '../js/valid.js';
import { toISO } from '../js/dates.js';
import { dueItems, dueTodos, compose } from './due.js';
import { send } from './webpush.js';

const API = 'https://api.github.com';

export async function main({ repo, token, test = false, now = new Date(), log = console.log }) {
  const call = (path, o = {}) => fetch(`${API}/repos/${repo}/contents/${path}`, { ...o, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', ...o.headers } });
  async function read(path) {
    const res = await call(path, { headers: { Accept: 'application/vnd.github.raw+json' } }); // raw also works over 1 MB
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub answered ${res.status} reading ${path}`);
    return JSON.parse(await res.text());
  }
  /** Changes a file from its latest copy, so a save from the app at the same moment isn't lost. */
  async function edit(path, message, change) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await call(path);
      if (!res.ok && res.status !== 404) throw new Error(`GitHub answered ${res.status} reading ${path}`);
      const file = res.ok ? await res.json() : null;
      const next = change(file ? JSON.parse(Buffer.from(file.content, 'base64').toString()) : null);
      const put = await call(path, { method: 'PUT', body: JSON.stringify({ message, content: Buffer.from(`${JSON.stringify(next, null, 1)}\n`).toString('base64'), ...(file && { sha: file.sha }) }) });
      if (put.ok) return;
      if (put.status !== 409 && put.status !== 422) throw new Error(`GitHub answered ${put.status} saving ${path}`);
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
    throw new Error(`Couldn't save ${path}`);
  }

  const push = await read('push.json'), devices = Object.entries(push?.devices || {});
  if (!devices.length) {
    if (test) throw new Error('No phone is set up. In the app, open Settings and tap Turn on notifications.');
    log('Notifications are off. Nothing to do.');
    return;
  }
  // GitHub can start its backup run many hours late. Don't buzz anyone at night, or with tomorrow's todos just after midnight.
  if (!test && (now.getHours() < 7 || now.getHours() >= 21)) { log('Started outside 7 AM to 9 PM. Nothing sent.'); return; }
  let open = [], fresh = [];
  let note = { title: 'Oh Right!', body: 'Notifications are working.' };
  if (!test) {
    const data = await read('data.json');
    if (!data) { log('No notes yet.'); return; }
    if (!isValid(data)) throw new Error("data.json isn't Oh Right! data");
    const sent = new Set((await read('sent.json'))?.keys);
    const today = toISO(now);
    open = [...dueTodos(data, today), ...dueItems(data, today)];
    fresh = open.filter((x) => !sent.has(x.key));
    log(`${open.length} due, ${fresh.length} new.`);
    if (!fresh.length) return;
    note = compose(fresh);
  }

  // web_push 8030 lets newer iPhones show it directly. Older ones hand it to sw.js.
  const message = { web_push: 8030, notification: { ...note, navigate: push.appUrl } };
  let delivered = 0;
  const gone = [], problems = [];
  for (const [id, device] of devices) {
    try {
      const res = await send(device, message, push.vapid, push.appUrl);
      if (res.ok) delivered++;
      else if (res.status === 404 || res.status === 410) gone.push([id, device.endpoint]);
      else problems.push(`Push service answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    } catch (e) { problems.push(`Couldn't reach the push service: ${e.message}`); }
  }
  log(`Sent to ${delivered} of ${devices.length} devices.`);
  if (delivered && !test) {
    // Finished or moved follow-ups and earlier days' todos drop out, so this file stays small.
    await edit('sent.json', 'Remember sent notifications', () => ({ version: 1, keys: open.map((x) => x.key) }));
  }
  if (gone.length) {
    await edit('push.json', 'Remove a phone that stopped accepting notifications', (was) => ({ ...was, devices: Object.fromEntries(Object.entries(was.devices).filter(([id, d]) => !gone.some(([g, endpoint]) => g === id && endpoint === d.endpoint))) }));
    problems.push('A phone stopped accepting notifications. Open Oh Right! on it to fix this.');
  }
  // Failing makes GitHub email you.
  if (problems.length) throw new Error(problems.join('\n'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main({ repo: process.env.GITHUB_REPOSITORY, token: process.env.GITHUB_TOKEN, test: process.env.SEND_TEST === 'true' })
    .catch((e) => { console.error(`::error::${e.message.replace(/\n/g, ' ')}`); process.exitCode = 1; });
}
