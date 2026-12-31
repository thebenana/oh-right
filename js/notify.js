// Turns notifications on for this device. The address to send them to goes in push.json in the PRIVATE data repo.
// The daily job there runs notify/send.js, which does the sending.
import * as cloud from './sync.js';
import { readJSON } from './store.js';

const LOCAL = 'oh-right:notify', FILE = 'push.json', JOB = '.github/workflows/notify.yml';
const CODE_REPO = 'https://github.com/thebenana/oh-right';
let status = { busy: false, error: '', job: null }; // job: 'missing', 'old' or 'ok'. null means not checked yet
const listeners = new Set();
export const onStatus = (fn) => listeners.add(fn);
export const getStatus = () => status;
const set = (patch) => { status = { ...status, ...patch }; for (const fn of listeners) fn(); };

export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const blocked = () => supported() && Notification.permission === 'denied';
const local = () => readJSON(LOCAL);
export const isOn = () => !!local() && supported() && Notification.permission === 'granted';

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** The key pair that proves a notification came from your own daily job. */
async function makeKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { publicKey: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)), privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d };
}

async function subscribe(publicKey, { fresh = false } = {}) {
  const { pushManager } = await navigator.serviceWorker.ready;
  const old = await pushManager.getSubscription();
  const sameKey = old?.options?.applicationServerKey && b64url(old.options.applicationServerKey) === publicKey;
  if (old && sameKey && !fresh) return old.toJSON();
  if (old) await old.unsubscribe();
  return (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) })).toJSON();
}

const slim = (s) => ({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } });
const isPush = (d) => d?.vapid?.publicKey && d.vapid.privateKey && d.devices && typeof d.devices === 'object';

/** Makes sure push.json holds this device's current address. */
async function register(id) {
  await cloud.editFile(FILE, async (was) => {
    const data = isPush(was) ? was : { version: 1, vapid: await makeKeys(), devices: {} };
    // The job removes addresses that stopped working, so a missing one needs replacing.
    const sub = slim(await subscribe(data.vapid.publicKey, { fresh: !!local() && !data.devices[id] }));
    const next = { ...data, appUrl: new URL('./', location.href).href.split('#')[0], devices: { ...data.devices, [id]: sub } };
    return JSON.stringify(next) === JSON.stringify(was) ? null : next;
  });
}

async function run(work) {
  if (status.busy) return false;
  set({ busy: true, error: '' });
  try { await work(); return true; } catch (e) {
    if (!(e instanceof cloud.SyncError)) console.error(e);
    set({ error: e instanceof cloud.SyncError ? e.message : "Couldn't set up notifications. Try again in a moment." });
    return false;
  } finally { set({ busy: false }); }
}
/** Files from before the timer can't tell its start from a test. */
export const jobState = (text) => (text === null ? 'missing' : /inputs\.daily/.test(text) ? 'ok' : 'old');
const checkJob = async () => set({ job: jobState(await cloud.readText(JOB)) });

/** Call straight from a tap: iPhones only ask for permission then. */
export async function turnOn() {
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') { set({}); return false; }
  return run(async () => {
    const id = local()?.id || crypto.randomUUID();
    await register(id);
    localStorage.setItem(LOCAL, JSON.stringify({ id }));
    await checkJob();
  });
}
export function turnOff() {
  return run(async () => {
    const id = local()?.id;
    await cloud.editFile(FILE, (was) => {
      if (!isPush(was) || !was.devices[id]) return null;
      const devices = { ...was.devices };
      delete devices[id];
      return { ...was, devices };
    });
    localStorage.removeItem(LOCAL);
    await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe();
  });
}
/** On opening the app: repairs the address if it changed or stopped working. */
export function check() {
  if (!isOn() || !cloud.isConnected() || !navigator.onLine) return Promise.resolve();
  return run(async () => { await register(local().id); await checkJob(); });
}

/** The daily job, with this phone's time zone filled in. */
export function jobFile(zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  return `name: Follow-up notifications
on:
  workflow_dispatch: # your timer starts it with "daily" on. The "Run workflow" button sends a test
    inputs:
      daily:
        description: Send today's real notification instead of a test
        type: boolean
        default: false
  schedule: # backup only. GitHub can start this hours late, and it sends only what hasn't been sent
    - cron: '17 9 * * *'
      timezone: '${zone}'
permissions:
  contents: write # to remember what was sent
concurrency: notify
jobs:
  notify:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - run: git clone --quiet --depth 1 ${CODE_REPO} app
      - run: node app/notify/send.js
        env:
          TZ: '${zone}'
          GITHUB_TOKEN: \${{ github.token }}
          SEND_TEST: \${{ github.event_name == 'workflow_dispatch' && !inputs.daily }}
`;
}
export async function jobLink() {
  const { repo, branch } = await cloud.repoInfo();
  if (status.job === 'old') return `https://github.com/${repo}/edit/${encodeURIComponent(branch)}/${JOB}`;
  return `https://github.com/${repo}/new/${encodeURIComponent(branch)}?filename=${encodeURIComponent(JOB)}&value=${encodeURIComponent(jobFile())}`;
}
