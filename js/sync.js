// Keeps data.json in a PRIVATE GitHub repo in step with this device. Refuses to use a public repo.
import * as store from './store.js';

const API = 'https://api.github.com';
const FILE = 'data.json';
let running = null, again = false, timer = null;
let status = { state: store.syncSettings() ? 'idle' : 'off', message: '' };
const listeners = new Set();
export const onStatus = (fn) => listeners.add(fn);
export const getStatus = () => status;
const set = (state, message = '') => { status = { state, message }; for (const fn of listeners) fn(status); };

const encode = (s) => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i += 8192) o += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(o); };
const decode = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

export class SyncError extends Error {}
async function call(cfg, path, options = {}) {
  let res;
  try {
    res = await fetch(`${API}/repos/${cfg.repo}${path}`, {
      ...options, cache: 'no-store', headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json' },
    });
  } catch { throw new SyncError("Can't reach GitHub. Your notes are safe on this device."); }
  if (res.status === 401) throw new SyncError('GitHub turned down the access key. It may have expired. Make a new one and connect again.');
  if (res.status === 403 || res.status === 429) {
    throw new SyncError(res.headers.get('x-ratelimit-remaining') === '0' ? 'GitHub asked for a pause. Try again later.'
      : 'The access key can’t write to this repo. Give it "Contents: Read and write".');
  }
  return res;
}

async function checkRepo(cfg) {
  const res = await call(cfg, '');
  if (res.status === 404) throw new SyncError(`Can't find ${cfg.repo}. Check the name, and that the key includes this repo.`);
  if (!res.ok) throw new SyncError(`GitHub answered with an error (${res.status}). Try again later.`);
  const repo = await res.json();
  if (repo.private !== true) throw new SyncError(`${cfg.repo} is public, so anyone could read your notes. Make it private, then connect again.`);
  return repo;
}

async function pull(cfg) {
  const res = await call(cfg, `/contents/${FILE}`);
  if (res.status === 404) return { data: null, sha: undefined };
  if (!res.ok) throw new SyncError(`GitHub answered with an error (${res.status}). Try again later.`);
  let file = await res.json();
  const sha = file.sha;
  if (file.encoding !== 'base64' || (!file.content && file.size)) { // over 1 MB
    const blob = await call(cfg, `/git/blobs/${sha}`);
    if (!blob.ok) throw new SyncError(`GitHub answered with an error (${blob.status}). Try again later.`);
    file = await blob.json();
  }
  let data;
  try { data = JSON.parse(decode(file.content)); } catch { /* handled below */ }
  // Never overwrite a file we can't read.
  if (!store.isValid(data)) throw new SyncError(`${FILE} in ${cfg.repo} isn't Oh Right! data, so nothing was changed.`);
  return { data, sha };
}

async function once(cfg) {
  await checkRepo(cfg);
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, sha } = await pull(cfg);
    if (data) store.mergeIn(data);
    const text = store.serialize(store.getState());
    if (data && text === store.serialize(data)) return;
    const res = await call(cfg, `/contents/${FILE}`, { method: 'PUT', body: JSON.stringify({ message: 'Update notes', content: encode(text), ...(sha && { sha }) }) });
    if (res.ok) return;
    if (res.status === 404) throw new SyncError('The access key can’t write to this repo. Give it "Contents: Read and write".');
    if (res.status !== 409 && res.status !== 422) throw new SyncError(`GitHub answered with an error (${res.status}). Try again later.`);
    await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); // another device saved first: pull and merge again
  }
  throw new SyncError('Another device kept saving at the same time. Try again in a moment.');
}

// ---------- other files in the data repo (notifications) ----------
export const isConnected = () => !!store.syncSettings();
function settings() {
  const cfg = store.syncSettings();
  if (!cfg) throw new SyncError('Connect GitHub sync first.');
  return cfg;
}
export async function repoInfo() { const cfg = settings(); return { repo: cfg.repo, branch: (await checkRepo(cfg)).default_branch || 'main' }; }
/** A small file's text, or null if it isn't there. */
export async function readText(path) {
  const res = await call(settings(), `/contents/${path}`);
  if (!res.ok && res.status !== 404) throw new SyncError(`GitHub answered with an error (${res.status}). Try again later.`);
  return res.ok ? decode((await res.json()).content) : null;
}
/** Changes a small JSON file. change(current or null) returns the new contents, or null to leave it alone. */
export async function editFile(path, change) {
  const cfg = settings();
  await checkRepo(cfg);
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await call(cfg, `/contents/${path}`);
    if (!res.ok && res.status !== 404) throw new SyncError(`GitHub answered with an error (${res.status}). Try again later.`);
    const file = res.ok ? await res.json() : null;
    let was = null;
    if (file) try { was = JSON.parse(decode(file.content)); } catch { throw new SyncError(`${path} in ${cfg.repo} can't be read, so nothing was changed.`); }
    const next = await change(was);
    if (!next) return;
    const put = await call(cfg, `/contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: 'Update notification settings', content: encode(JSON.stringify(next, null, 1)), ...(file && { sha: file.sha }) }) });
    if (put.ok) return;
    if (put.status === 404) throw new SyncError('The access key can’t write to this repo. Give it "Contents: Read and write".');
    if (put.status !== 409 && put.status !== 422) throw new SyncError(`GitHub answered with an error (${put.status}). Try again later.`);
    await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
  }
  throw new SyncError('GitHub was busy saving something else. Try again in a moment.');
}

export function sync() {
  const cfg = store.syncSettings();
  if (!cfg) return Promise.resolve();
  if (running) { again = true; return running; }
  clearTimeout(timer);
  running = (async () => {
    set('busy');
    try {
      do { again = false; await once(cfg); } while (again);
      set('ok');
    } catch (e) {
      set('error', e instanceof SyncError ? e.message : 'Sync stopped unexpectedly. Your notes are safe on this device.');
      if (!(e instanceof SyncError)) console.error(e);
    } finally { running = null; }
  })();
  return running;
}
export const syncSoon = () => { if (running) { again = true; return; } clearTimeout(timer); timer = setTimeout(sync, 2500); };

export async function connect(repo, token) {
  repo = repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/(\.git)?\/*$/i, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { set('error', 'Write the repo as owner/name, such as yourname/oh-right-data.'); return false; }
  const cfg = { repo, token: token.trim() };
  set('busy');
  try { await checkRepo(cfg); await pull(cfg); } catch (e) { set('error', e.message); return false; }
  store.saveSyncSettings(cfg);
  await sync();
  return status.state === 'ok';
}
export function disconnect() { clearTimeout(timer); store.saveSyncSettings(null); set('off'); }

if (typeof window !== 'undefined') {
  store.onChange((source) => { if (source === 'local' && store.syncSettings()) syncSoon(); });
  window.addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => sync());
}
