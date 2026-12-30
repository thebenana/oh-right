// Everything lives in localStorage on this device. Writes are immediate, so closing the app never loses a note.
// The key names predate the app's current name. Changing them would hide notes already saved.
const DATA = 'people-keeper:data', SETTINGS = 'people-keeper:sync';
const EMPTY = () => ({ version: 1, people: {}, notes: {} });

export function readJSON(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
let state = readJSON(DATA) || EMPTY();
let revision = 0;
const listeners = new Set();

export const getState = () => state;
export const getRevision = () => revision;
export const onChange = (fn) => listeners.add(fn);
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

function commit(next, source) {
  localStorage.setItem(DATA, JSON.stringify(next)); // throws if storage is full; callers show it
  state = next;
  revision++;
  for (const fn of listeners) fn(source);
}

/** Saves changed records in one go: put({people: [..], notes: [..]}) */
export function put({ people = [], notes = [] }) {
  const next = { ...state, people: { ...state.people }, notes: { ...state.notes } };
  for (const [table, rows] of [['people', people], ['notes', notes]]) {
    for (const r of rows) next[table][r.id] = { ...r, updatedAt: Math.max(Date.now(), (next[table][r.id]?.updatedAt || 0) + 1) };
  }
  commit(next, 'local');
}
// Deleted records leave a blank marker behind so other devices delete them too.
export const remove = (table, ids) => put({ [table]: ids.map((id) => ({ id, deleted: true })) });

export const people = () => Object.values(state.people).filter((p) => !p.deleted).sort((a, b) => a.name.localeCompare(b.name));
export const notes = () => Object.values(state.notes).filter((n) => !n.deleted).sort((a, b) => b.createdAt - a.createdAt);
export const person = (id) => { const p = state.people[id]; return p && !p.deleted ? p : null; };
export const note = (id) => { const n = state.notes[id]; return n && !n.deleted ? n : null; };

const isTable = (t) => t && typeof t === 'object' && !Array.isArray(t);
export function isValid(d) {
  return isTable(d) && isTable(d.people) && isTable(d.notes)
    && Object.values(d.people).every((p) => p && p.id && (p.deleted || typeof p.name === 'string'))
    && Object.values(d.notes).every((n) => n && n.id && (n.deleted || (typeof n.text === 'string' && Array.isArray(n.items))));
}

/** Combines two copies record by record. The newer edit wins. */
export function merge(a, b) {
  const out = EMPTY();
  for (const table of ['people', 'notes']) {
    for (const id of new Set([...Object.keys(a[table]), ...Object.keys(b[table])])) {
      const x = a[table][id], y = b[table][id];
      if (!x || !y) { out[table][id] = x || y; continue; }
      const dx = x.updatedAt || 0, dy = y.updatedAt || 0;
      out[table][id] = dx !== dy ? (dx > dy ? x : y) : (JSON.stringify(x) >= JSON.stringify(y) ? x : y);
    }
  }
  return out;
}
/** Same text whatever order records were added in, so unchanged data is never re-uploaded. */
export function serialize(d) {
  const sorted = (t) => Object.fromEntries(Object.keys(t).sort().map((k) => [k, t[k]]));
  return JSON.stringify({ version: 1, people: sorted(d.people), notes: sorted(d.notes) }, null, 1);
}
export function mergeIn(other) {
  const next = merge(state, other);
  if (serialize(next) !== serialize(state)) commit(next, 'sync');
}

export const syncSettings = () => readJSON(SETTINGS);
export const saveSyncSettings = (s) => (s ? localStorage.setItem(SETTINGS, JSON.stringify(s)) : localStorage.removeItem(SETTINGS));
