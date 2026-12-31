import * as store from './store.js';
import * as cloud from './sync.js';
import * as notify from './notify.js';
import { parseNote, buildIndex, shortText, dueFor, KINDS } from './parse.js';
import { toISO, fromISO, addDays, nextBirthday } from './dates.js';
import { DAYS, EVERY_DAY, WEEKDAYS, isOnDay, daysText } from './todos.js';
import { followKeyboard } from './keyboard.js';
import { parseVCards, matchContacts } from './vcard.js';

// ---------- small helpers ----------
const $ = (s) => document.querySelector(s);
/** Builds an element. Text is always set as text, never as HTML. */
function h(tag, props, ...kids) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (name === 'button') el.type = 'button';
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const GROUPS = { family: 'Family', friends: 'Friends', work: 'Work', new: 'New' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const todayISO = () => toISO(new Date());
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
function niceDate(iso) {
  const d = fromISO(iso), days = Math.round((d - fromISO(todayISO())) / 864e5);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
}
const niceBirthday = (b) => `${MONTHS[b.month - 1]} ${b.day}${b.year ? `, ${b.year}` : ''}`;
function whenText({ start, end }) {
  if (start === end) return niceDate(start);
  const wholeMonth = start.slice(0, 7) === end.slice(0, 7) && start.endsWith('-01') && toISO(addDays(fromISO(end), 1)).endsWith('-01');
  return wholeMonth ? `${MONTHS[start.slice(5, 7) - 1]} ${start.slice(0, 4)}` : `${niceDate(start)} to ${niceDate(end)}`;
}
const madeOn = (n) => niceDate(toISO(new Date(n.createdAt)));
const nameOf = (id) => store.person(id)?.name;
const first = (p) => (p.nicknames?.[0] || p.name.split(/\s+/)[0]);
function face(p, big) {
  let n = 0;
  for (const c of p.id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  const words = p.name.trim().split(/\s+/);
  return h(`span.face.f${n % 6}${big ? '.big' : ''}`, { 'aria-hidden': 'true' }, ([...words[0]][0] + (words.length > 1 ? [...words.at(-1)][0] : '')).toUpperCase());
}

let toastTimer;
function toast(text, action, run) {
  clearTimeout(toastTimer);
  $('#toast').replaceChildren(h('div', null, h('span', null, text), action && h('button', { onclick: () => { $('#toast').replaceChildren(); run(); } }, action)));
  toastTimer = setTimeout(() => $('#toast').replaceChildren(), 6000);
}
/** Saves, and says so plainly if the device is out of room. */
function save(change) {
  try { store.put(change); return true; } catch (e) { console.error(e); toast("Couldn't save. This device is out of storage for the app."); return false; }
}

function sheet(title, build) {
  const back = document.activeElement;
  const dlg = h('dialog', { 'aria-label': title });
  const close = () => dlg.close();
  const body = h('div');
  const draw = () => body.replaceChildren(...[build({ close, draw })].flat(9).filter(Boolean));
  dlg.append(h('div.sheet', null, h('header', null, h('h2', null, title), h('button.link', { onclick: close }, 'Close')), body));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => { dlg.remove(); render(); if (back?.isConnected) back.focus?.({ preventScroll: true }); });
  document.body.append(dlg);
  draw();
  dlg.showModal();
}

// ---------- items: the chips under a note ----------
let index = null;
const nameIndex = () => (index ??= buildIndex(store.people()));

function followText(f) {
  if (!f) return 'No follow-up';
  if (f.done) return 'Followed up';
  return f.due <= todayISO() ? 'Follow up now' : `Follow up ${niceDate(f.due)}`;
}
/** One item with its chips. change(patch) saves the edit. */
function itemRow(item, change, { showText = true } = {}) {
  const who = item.personIds.map(nameOf).filter(Boolean);
  const choose = () => pickPeople(item, (personIds) => change({ personIds, candidates: undefined, asked: undefined }));
  return h('div.item', null,
    showText && h('p', null, item.text),
    h('div.chips', null,
      h(`button.chip${who.length ? '' : '.need'}`, { onclick: choose }, who.length ? who.join(', ') : item.candidates ? `Which ${item.asked}?` : 'Who is this?'),
      h(`span.chip${item.kind === 'note' ? '.off' : ''}`, null, KINDS[item.kind],
        h('select', { 'aria-label': 'Filed as', onchange: (e) => change({ kind: e.target.value }) },
          Object.entries(KINDS).map(([k, v]) => h('option', { value: k, selected: k === item.kind }, v)))),
      h(`button.chip${item.followUp && !item.followUp.done ? '.follow' : '.off'}`, {
        'aria-pressed': String(!!item.followUp && !item.followUp.done),
        onclick: () => change({ followUp: item.followUp && !item.followUp.done ? null : { due: dueFor(item.when), done: false } }),
      }, followText(item.followUp)),
      item.birthday && h('span.chip', null, `Birthday ${niceBirthday(item.birthday)}`)));
}
const editItem = (id, i) => (patch) => {
  const n = store.note(id);
  if (!n) return;
  const items = n.items.map((x, k) => (k === i ? { ...x, ...patch } : x));
  save({ notes: [{ ...n, items }], people: patch.personIds ? birthdaysFrom([items[i]]) : [] });
};
/** People whose birthday was just written in a note. */
function birthdaysFrom(items) {
  return items.filter((i) => i.birthday && i.personIds.length === 1).map((i) => {
    const p = store.person(i.personIds[0]);
    return p && { ...p, birthday: { ...i.birthday, year: i.birthday.year || (p.birthday?.month === i.birthday.month && p.birthday?.day === i.birthday.day ? p.birthday.year : null) } };
  }).filter(Boolean);
}
function makePerson(name, group = 'new', more = {}) {
  const p = { id: store.newId(), name: name.trim(), nicknames: [], group, birthday: null, met: '', work: '', createdAt: Date.now(), ...more };
  return save({ people: [p] }) ? p : null;
}

function pickPeople(item, done, newName) {
  let query = '', chosen = new Set(item.personIds);
  sheet('Who is this about?', ({ close }) => {
    const list = h('div.list');
    const finish = (ids) => { close(); done(ids); };
    const fill = () => {
      const q = query.trim().toLowerCase(), all = store.people();
      const rank = (p) => (item.candidates?.includes(p.id) ? 0 : chosen.has(p.id) ? 1 : 2);
      const hits = all.filter((p) => !q || [p.name, ...p.nicknames].some((n) => n.toLowerCase().includes(q))).sort((a, b) => rank(a) - rank(b)).slice(0, 60);
      const add = query.trim() || newName;
      const adder = add && !all.some((p) => p.name.toLowerCase() === add.toLowerCase())
        && h('button', { onclick: () => { const p = makePerson(add); if (p) finish([...chosen, p.id]); } }, h('span.grow', null, h('strong', null, `Add ${add}`), h('span.soft', null, ' as a new person')));
      list.replaceChildren(...[adder, ...hits.map((p) => h('div.row', null,
        h('button.row.grow', { onclick: () => finish(chosen.size && !chosen.has(p.id) ? [...chosen, p.id] : [p.id]) }, face(p), h('span.grow', null, p.name, p.met && h('span.soft.small', null, ` · ${p.met}`))),
        chosen.has(p.id) && h('button.link', { onclick: () => { chosen.delete(p.id); if (!chosen.size) item = { ...item, personIds: [] }; fill(); } }, 'Remove'))),
      !adder && !hits.length && h('p.soft', null, 'Type a name to add your first person.')].filter(Boolean));
    };
    fill();
    return [h('input.input', { type: 'search', placeholder: 'Search or type a new name', 'aria-label': 'Search or type a new name', autocapitalize: 'words', autocomplete: 'off', oninput: (e) => { query = e.target.value; fill(); } }), h('div.stack', null, list,
      item.personIds.length > 0 && h('button.btn.quiet', { onclick: () => finish([...chosen]) }, 'Done'))];
  });
}

// ---------- jot box ----------
const drafts = {};
function jotBox(personId = null) {
  const key = personId || 'home';
  const d = (drafts[key] ??= { text: '', edits: {} });
  const preview = h('div.preview', { 'aria-live': 'polite' });
  const button = h('button.btn', { onclick: submit }, 'Save');
  const p = personId && store.person(personId);
  const area = h('textarea', {
    rows: 3, enterkeyhint: 'done', 'aria-label': p ? `Note about ${p.name}` : 'New note', autocapitalize: 'sentences',
    placeholder: p ? `Something about ${first(p)}` : store.people().length ? 'Sarah going to Portugal in May' : 'Dave loves golf, moving in June',
    oninput: () => { d.text = area.value; if (!d.text.trim()) d.edits = {}; draw(); },
    onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } },
  });
  area.value = d.text;
  function read() {
    const r = parseNote(d.text, nameIndex(), { personId });
    // Chip changes made before saving carry over while the note keeps the same number of parts.
    if (d.count !== r.items.length) { d.edits = {}; d.count = r.items.length; }
    r.items = r.items.map((x, i) => ({ ...x, ...d.edits[i] }));
    return r;
  }
  function draw() {
    const r = read();
    button.disabled = !r.items.length;
    preview.replaceChildren(...r.items.map((item, i) => itemRow(item, (patch) => {
      d.edits[i] = { ...d.edits[i], ...patch };
      // A person picked for one part fills the other parts that have nobody.
      if (patch.personIds) r.items.forEach((x, k) => { if (k !== i && !x.personIds.length) d.edits[k] = { ...d.edits[k], personIds: patch.personIds, candidates: undefined, asked: undefined }; });
      draw();
    }, { showText: r.items.length > 1 })));
  }
  function submit() {
    const r = read();
    if (!r.items.length) return;
    const n = { id: store.newId(), text: r.text, items: r.items, createdAt: Date.now() };
    const changed = birthdaysFrom(n.items), before = changed.map((x) => store.person(x.id));
    if (!save({ notes: [n], people: changed })) return;
    drafts[key] = { text: '', edits: {} };
    render();
    const open = n.items.findIndex((i) => !i.personIds.length);
    if (open >= 0) {
      pickPeople(n.items[open], (ids) => {
        const now = store.note(n.id);
        const items = now.items.map((x) => (x.personIds.length ? x : { ...x, personIds: ids, candidates: undefined, asked: undefined }));
        save({ notes: [{ ...now, items }], people: birthdaysFrom(items) });
        if (ids.length) toast(`Saved to ${ids.map(nameOf).join(', ')}`);
      }, r.newName);
      return;
    }
    const names = [...new Set(n.items.flatMap((i) => i.personIds))].map(nameOf);
    toast(`Saved to ${names.join(', ')}`, 'Undo', () => {
      store.remove('notes', [n.id]);
      if (before.length) save({ people: before });
      drafts[key] = { text: d.text, edits: d.edits, count: d.count };
      render();
    });
  }
  draw();
  return h('div.jot', null, area, preview, button);
}

// ---------- lists ----------
const allItems = () => store.notes().flatMap((n) => n.items.map((item, i) => ({ n, item, i })));
const openFollowUps = () => allItems().filter((x) => x.item.followUp && !x.item.followUp.done).sort((a, b) => a.item.followUp.due.localeCompare(b.item.followUp.due));

function askRow({ n, item, i }, onPerson) {
  const change = editItem(n.id, i), who = item.personIds.map(store.person).filter(Boolean);
  const asked = () => { change({ followUp: { ...item.followUp, done: true, doneAt: todayISO() } }); toast('Marked as asked', 'Undo', () => change({ followUp: item.followUp })); };
  const later = () => { const due = toISO(addDays(new Date(), 14)); change({ followUp: { due, done: false } }); toast(`Back ${niceDate(due)}`, 'Undo', () => change({ followUp: item.followUp })); };
  return h('div', null,
    h('button.row', { onclick: () => (onPerson || !who[0] ? openNote(n.id) : go(`#/person/${who[0].id}`)) }, !onPerson && who[0] && face(who[0]),
      h('span.grow', null, !onPerson && h('strong', null, who.map((p) => p.name).join(', ') || 'Someone'), !onPerson && h('br'), shortText(item, who[0]),
        h('span.soft.small', null, item.when ? ` · ${whenText(item.when)}` : ` · noted ${madeOn(n)}`))),
    h('div.actions', null, h('button.pill.main', { onclick: asked }, 'Asked'), h('button.pill', { onclick: later }, 'Later')));
}

function noteCard(n) {
  return h('div', null, h('button.row', { onclick: () => openNote(n.id), 'aria-label': `Edit note: ${n.text}` }, h('span.grow', null, n.text, h('span.soft.small', null, ` · ${madeOn(n)}`))),
    n.items.map((item, i) => itemRow(item, editItem(n.id, i), { showText: n.items.length > 1 })));
}

function openNote(id) {
  const n = store.note(id);
  if (!n) return;
  let text = n.text;
  sheet('Edit note', ({ close, draw }) => {
    const cur = store.note(id);
    if (!cur) return null;
    return [
      h('textarea.input', { rows: 3, 'aria-label': 'Note', value: text, oninput: (e) => { text = e.target.value; } }),
      h('div.stack', null, h('button.btn.quiet', {
        onclick: () => {
          if (!text.trim()) return;
          const r = parseNote(text, nameIndex(), { now: new Date(cur.createdAt) }), old = cur.items[0];
          const same = r.items.length === cur.items.length;
          const items = r.items.map((x, i) => {
            const was = same ? cur.items[i] : old;
            return { ...x, personIds: x.personIds.length ? x.personIds : was.personIds, ...(same && was.followUp?.done && { followUp: was.followUp }) };
          });
          if (save({ notes: [{ ...cur, text: r.text, items }], people: birthdaysFrom(items) })) { text = r.text; draw(); toast('Saved and sorted again'); }
        },
      }, 'Save new wording')),
      cur.items.map((item, i) => h('div', null, h('h2', null, cur.items.length > 1 ? item.text : 'Filed as'),
        itemRow(item, (patch) => { editItem(id, i)(patch); draw(); }, { showText: false }),
        item.followUp && !item.followUp.done && h('label.field', null, h('span', null, 'Follow up on'),
          h('input.input', { type: 'date', value: item.followUp.due, onchange: (e) => { if (e.target.value) { editItem(id, i)({ followUp: { due: e.target.value, done: false } }); draw(); } } })))),
      h('div.stack', null, h('button.btn.bad', { onclick: () => { const keep = store.note(id); store.remove('notes', [id]); close(); toast('Note deleted', 'Undo', () => save({ notes: [keep] })); } }, 'Delete note')),
    ];
  });
}

// ---------- personal reminders ----------
function dayPicker(days, change) {
  const box = h('div');
  const draw = () => box.replaceChildren(
    h('div.days', { role: 'group', 'aria-label': 'Days' }, DAYS.map((name, d) => h('button', { 'aria-label': name, 'aria-pressed': String(days.includes(d)), onclick: () => set(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort()) }, name[0]))),
    h('div.presets', null, h('span.soft.small.grow', { role: 'status' }, days.length ? daysText(days) : 'Which days?'),
      [['Every day', EVERY_DAY], ['Weekdays', WEEKDAYS], ['Clear', []]].map(([label, all]) => all.join() !== days.join() && h('button.link.small', { onclick: () => set([...all]) }, label)).filter(Boolean)));
  const set = (next) => { days = next; change(days); draw(); };
  draw();
  return box;
}
const freshTodo = () => ({ text: '', days: [] });
let todoDraft = freshTodo();
function todoBox() {
  const button = h('button.btn', { onclick: add }, 'Add');
  const check = () => { button.disabled = !todoDraft.text.trim() || !todoDraft.days.length; };
  function add() {
    const text = todoDraft.text.trim(), days = todoDraft.days;
    if (!text || !days.length) return;
    if (!save({ todos: [{ id: store.newId(), text, days, doneOn: null, createdAt: Date.now() }] })) return;
    todoDraft = freshTodo();
    render();
    toast(`Added. ${daysText(days)}.`);
  }
  const input = h('input.input', {
    value: todoDraft.text, placeholder: 'Stretch', 'aria-label': 'New reminder', maxlength: 80, autocapitalize: 'sentences', autocomplete: 'off', enterkeyhint: 'done',
    oninput: (e) => { todoDraft.text = e.target.value; check(); },
    onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } },
  });
  check();
  return h('div.jot', null, input, dayPicker(todoDraft.days, (days) => { todoDraft.days = days; check(); }), button);
}
const todayTodos = () => store.todos().filter((t) => isOnDay(t, todayISO()));
function todoRow(t, { check = true, days = true } = {}) {
  const today = todayISO();
  return h('div.row.todo', null,
    check && h('label.tick', null, h('input', { type: 'checkbox', checked: t.doneOn === today, 'aria-label': `Done: ${t.text}`, onchange: (e) => { const now = store.todo(t.id); if (now) save({ todos: [{ ...now, doneOn: e.target.checked ? todayISO() : null }] }); } })),
    h('button.grow', { onclick: () => openTodo(t.id), 'aria-label': `Edit ${t.text}` }, h('span.what', null, t.text), days && h('br'), days && h('span.soft.small', null, daysText(t.days))));
}
function openTodo(id) {
  const t = store.todo(id);
  if (!t) return;
  let { text, days } = t;
  sheet('Edit reminder', ({ close }) => {
    const button = h('button.btn', { onclick: () => { const now = store.todo(id); if (!now || save({ todos: [{ ...now, text: text.trim(), days }] })) close(); } }, 'Save');
    const check = () => { button.disabled = !text.trim() || !days.length; };
    return [
      h('input.input', { value: text, 'aria-label': 'Reminder', maxlength: 80, autocapitalize: 'sentences', autocomplete: 'off', oninput: (e) => { text = e.target.value; check(); } }),
      dayPicker(days, (d) => { days = d; check(); }),
      h('div.stack', null, button, h('button.btn.bad', { onclick: () => { const keep = store.todo(id); store.remove('todos', [id]); close(); if (keep) toast('Reminder deleted', 'Undo', () => save({ todos: [keep] })); } }, 'Delete reminder')),
    ];
  });
}
function remindersScreen() {
  const today = todayTodos(), other = store.todos().filter((t) => !today.includes(t));
  const ready = notify.isOn() && cloud.isConnected() && notify.getStatus().job !== 'missing';
  return [
    h('h1', null, 'Reminders'),
    h('p.soft', null, ready ? 'These come in your daily notification, around 9 AM, on the days you pick.' : 'Pick the days for each one. To get them in a daily notification, finish setting up notifications.'),
    !ready && h('button.link', { onclick: () => go('#/settings') }, 'Set up notifications'),
    todoBox(),
    today.length > 0 && [h('h2', null, 'Today'), h('div.list', null, today.map((t) => todoRow(t)))],
    other.length > 0 && [h('h2', null, 'Other days'), h('div.list', null, other.map((t) => todoRow(t, { check: false })))],
  ];
}

// ---------- screens ----------
let showAllNotes = false;
function homeScreen() {
  const todos = todayTodos();
  const now = todayISO(), open = openFollowUps().filter((x) => x.item.personIds.some(store.person));
  const due = open.filter((x) => x.item.followUp.due <= now), next = open.filter((x) => x.item.followUp.due > now).slice(0, 5);
  const loose = store.notes().filter((n) => n.items.some((i) => !i.personIds.some(store.person)));
  const bdays = store.people().filter((p) => p.birthday).map((p) => ({ p, ...nextBirthday(p.birthday) })).filter((b) => b.days <= 30).sort((a, b) => a.days - b.days);
  const recent = store.notes().filter((n) => !loose.includes(n)), shown = recent.slice(0, showAllNotes ? 300 : 8);
  return [
    h('h1', null, 'Oh Right!'), jotBox(),
    todos.length > 0 && [h('h2', null, 'To do today'), h('div.list', null, todos.map((t) => todoRow(t, { days: false })))],
    loose.length > 0 && [h('h2', null, 'Needs a person'), h('div.list', null, loose.map(noteCard))],
    due.length > 0 && [h('h2', null, 'Ask about'), h('div.list.ask', null, due.map((x) => askRow(x)))],
    bdays.length > 0 && [h('h2', null, 'Birthdays'), h('div.list', null, bdays.map((b) => h('button', { onclick: () => go(`#/person/${b.p.id}`) }, face(b.p), h('span.grow', null, b.p.name, b.turning ? h('span.soft', null, ` turns ${b.turning}`) : ''), h('span.soft', null, niceDate(b.date)))))],
    next.length > 0 && [h('h2', null, 'Coming up'), h('div.list', null, next.map(({ n, item }) => { const p = item.personIds.map(store.person).find(Boolean); return h('button', { onclick: () => openNote(n.id) }, face(p), h('span.grow', null, h('strong', null, p.name), h('br'), shortText(item, p)), h('span.soft.small', null, niceDate(item.followUp.due))); }))],
    recent.length > 0 && [h('h2', null, 'Recent notes'), h('div.list', null, shown.map(noteCard)), recent.length > shown.length && !showAllNotes && h('button.link', { onclick: () => { showAllNotes = true; render(); } }, 'Show more')],
    !store.people().length && h('p.soft', { style: null }, h('br'), 'Write a note about anyone to add your first person, or bring people in from your contacts.', h('br'), h('button.link', { onclick: () => go('#/settings') }, 'Import contacts')),
  ];
}

let filter = 'all', search = '';
function peopleScreen() {
  const list = h('div.list'), count = h('p.soft.small', { 'aria-live': 'polite' });
  const fill = () => {
    const q = search.trim().toLowerCase(), notes = q ? store.notes() : [];
    const hits = store.people().filter((p) => (filter === 'all' || (filter === 'nobday' ? !p.birthday : p.group === filter)))
      .map((p) => {
        if (!q || [p.name, ...p.nicknames, p.met, p.work].some((s) => s?.toLowerCase().includes(q))) return { p, sub: [p.work, p.met].filter(Boolean).join(' · ') };
        const it = notes.flatMap((n) => n.items).find((i) => i.personIds.includes(p.id) && i.text.toLowerCase().includes(q));
        return it && { p, sub: it.text };
      }).filter(Boolean);
    count.textContent = plural(hits.length, 'person', 'people');
    list.hidden = !hits.length;
    list.replaceChildren(...hits.slice(0, 500).map(({ p, sub }) => h('button', { onclick: () => go(`#/person/${p.id}`) }, face(p), h('span.grow', null, p.name, sub && h('br'), sub && h('span.soft.small', null, sub)))));
  };
  fill();
  return [
    h('div.row', null, h('h1.grow', null, 'People'), h('button.link', { onclick: () => editPerson(null) }, 'Add person')),
    h('label.field', null, h('input.input', { type: 'search', value: search, placeholder: 'Search names and notes', 'aria-label': 'Search names and notes', autocomplete: 'off', oninput: (e) => { search = e.target.value; fill(); } })),
    h('div.filters', null, Object.entries({ all: 'All', ...GROUPS, nobday: 'No birthday' }).map(([k, v]) => h(`button.pill${filter === k ? '.on' : ''}`, { 'aria-pressed': String(filter === k), onclick: () => { filter = k; render(); } }, v))),
    h('div.stack', null, count, list),
  ];
}

const SECTIONS = [['like', 'Likes'], ['dislike', "Doesn't like"], ['gift', "Gifts you've given"], ['idea', 'Gift ideas'], ['fact', 'About'], ['plan', 'Plans']];
const itemsFor = (id) => allItems().filter((x) => x.item.personIds.includes(id));
const isAsk = (x) => x.item.followUp && !x.item.followUp.done;

function summary(p) {
  const mine = itemsFor(p.id), out = [p.name];
  if (p.birthday) out.push(`Birthday: ${niceBirthday(p.birthday)}`);
  if (p.work) out.push(`Work: ${p.work}`);
  if (p.met) out.push(`Met: ${p.met}`);
  const block = (t, rows) => rows.length && out.push('', t, ...rows.map((x) => `- ${shortText(x.item, p)}${x.item.when ? ` (${whenText(x.item.when)})` : ''}`));
  block('Ask about', mine.filter(isAsk));
  for (const [k, t] of SECTIONS) block(t, mine.filter((x) => x.item.kind === k && !isAsk(x)));
  block('Notes', mine.filter((x) => x.item.kind === 'note' && !isAsk(x)));
  return out.join('\n');
}

function personScreen(id) {
  const p = store.person(id);
  if (!p) return [h('h1', null, 'Person not found'), h('button.link', { onclick: () => go('#/people') }, 'See everyone')];
  const mine = itemsFor(id), asks = mine.filter(isAsk).sort((a, b) => a.item.followUp.due.localeCompare(b.item.followUp.due));
  const ids = new Set(mine.map((x) => x.n.id)), b = p.birthday && nextBirthday(p.birthday);
  const pickOf = (k, n) => mine.filter((x) => x.item.kind === k && !isAsk(x)).slice(0, n).map((x) => shortText(x.item, p));
  const quick = [
    ...asks.slice(0, 2).map((x) => `Ask: ${shortText(x.item, p)}`), ...pickOf('like', 1), ...pickOf('dislike', 1),
    ...mine.filter((x) => x.item.kind === 'gift').slice(0, 1).map((x) => `Last gift: ${shortText(x.item, p)}`),
    b && b.days <= 30 && `Birthday ${niceDate(b.date)}${b.turning ? `, turning ${b.turning}` : ''}`,
  ].filter(Boolean);
  return [
    h('button.link', { onclick: () => go('#/people') }, 'All people'),
    h('div.row', null, face(p, true), h('div.grow', null, h('h1', null, p.name), h('p.soft', null, [GROUPS[p.group], p.birthday && `Birthday ${niceBirthday(p.birthday)}`].filter(Boolean).join(' · ') || 'No birthday yet')), h('button.link', { onclick: () => editPerson(p) }, 'Edit')),
    (p.work || p.met) && h('p.soft', null, [p.work, p.met && `Met: ${p.met}`].filter(Boolean).join(' · ')),
    quick.length > 1 && h('div.refresher', null, h('h2', null, 'Before you see them'), h('ul', null, quick.map((q) => h('li', null, q)))),
    jotBox(id),
    asks.length > 0 && [h('h2', null, 'Ask about'), h('div.list.ask', null, asks.map((x) => askRow(x, true)))],
    SECTIONS.map(([k, title]) => {
      const rows = mine.filter((x) => x.item.kind === k && !isAsk(x));
      return rows.length > 0 && [h('h2', null, title), h('div.list', null, rows.map(({ n, item }) => h('button', { onclick: () => openNote(n.id) }, h('span.grow', null, shortText(item, p)), h('span.soft.small', null, item.when ? whenText(item.when) : madeOn(n)))))];
    }),
    ids.size > 0 && [h('h2', null, 'All notes, as you wrote them'), h('div.list', null, store.notes().filter((n) => ids.has(n.id)).map((n) => h('button', { onclick: () => openNote(n.id) }, h('span.grow', null, n.text), h('span.soft.small', null, madeOn(n)))))],
    mine.length > 0 && h('div.stack', null, h('button.btn.quiet', { onclick: async () => { try { await navigator.clipboard.writeText(summary(p)); toast('Copied everything about ' + first(p)); } catch { toast("Couldn't copy on this device"); } } }, `Copy everything about ${first(p)}`)),
  ];
}

function editPerson(p) {
  const f = { name: p?.name || '', nick: (p?.nicknames || []).join(', '), group: p?.group ?? 'new', met: p?.met || '', work: p?.work || '', month: p?.birthday?.month || '', day: p?.birthday?.day || '', year: p?.birthday?.year || '' };
  const err = h('p.error', { role: 'alert' });
  const field = (label, key, more) => h('label.field', null, h('span', null, label), h('input.input', { value: f[key], autocomplete: 'off', oninput: (e) => { f[key] = e.target.value; }, ...more }));
  sheet(p ? 'Edit person' : 'Add person', ({ close }) => [
    field('Name', 'name', { autocapitalize: 'words' }),
    field('What you call them', 'nick', { placeholder: 'Mom, Lin', autocapitalize: 'words' }),
    h('label.field', null, h('span', null, 'Group'), h('select.input', { onchange: (e) => { f.group = e.target.value; } }, h('option', { value: '', selected: !f.group }, 'None'), Object.entries(GROUPS).map(([k, v]) => h('option', { value: k, selected: f.group === k }, v)))),
    h('div.field', null, h('span', null, 'Birthday (year is optional)'), h('div.three', null,
      h('select.input', { 'aria-label': 'Birth month', onchange: (e) => { f.month = e.target.value; } }, h('option', { value: '' }, 'Month'), MONTHS.map((m, i) => h('option', { value: i + 1, selected: f.month === i + 1 }, m))),
      h('input.input', { 'aria-label': 'Birth day', placeholder: 'Day', inputmode: 'numeric', value: f.day, oninput: (e) => { f.day = e.target.value; } }),
      h('input.input', { 'aria-label': 'Birth year', placeholder: 'Year', inputmode: 'numeric', value: f.year, oninput: (e) => { f.year = e.target.value; } }))),
    field('How you met', 'met', { placeholder: "Jen's party" }), field('Work', 'work'), err,
    h('div.stack', null, h('button.btn', {
      onclick: () => {
        if (!f.name.trim()) { err.textContent = 'Add a name.'; return; }
        const m = +f.month, d = +f.day, y = f.year ? +f.year : null;
        let birthday = null;
        if (m || f.day || y) {
          if (!m || !Number.isInteger(d) || d < 1 || d > new Date(y || 2024, m, 0).getDate() || (y && (y < 1900 || y > new Date().getFullYear()))) { err.textContent = "That birthday doesn't look right. Check the month, day and year."; return; }
          birthday = { month: m, day: d, year: y };
        }
        const v = { name: f.name.trim(), nicknames: f.nick.split(',').map((s) => s.trim()).filter(Boolean), group: f.group, met: f.met.trim(), work: f.work.trim(), birthday };
        if (p) { if (save({ people: [{ ...store.person(p.id), ...v }] })) close(); } else { const made = makePerson(v.name, v.group, v); if (made) { close(); go(`#/person/${made.id}`); } }
      },
    }, 'Save'), p && h('button.btn.bad', {
      onclick: () => {
        const only = store.notes().filter((n) => n.items.every((i) => i.personIds.length && i.personIds.every((x) => x === p.id)));
        if (!confirm(`Delete ${p.name}${only.length ? ` and ${plural(only.length, 'note')} only about them` : ''}? This can't be undone here.`)) return;
        store.remove('people', [p.id]);
        if (only.length) store.remove('notes', only.map((n) => n.id));
        close(); go('#/people');
      },
    }, 'Delete person'))]);
}

// ---------- contacts ----------
function chooseFile(accept, use) {
  const input = h('input', { type: 'file', accept, onchange: async () => { const file = input.files[0]; if (file) use(await file.text()); } });
  input.click();
}
function importContacts(text) {
  const found = matchContacts(parseVCards(text), store.people());
  if (!found.length) { toast('No contacts found in that file. Choose the .vcf file from Contacts.'); return; }
  const fresh = found.filter((f) => !f.existing), updates = found.filter((f) => f.adds.length);
  const chosen = new Set(updates);
  let query = '', group = '';
  sheet('Import contacts', ({ close }) => {
    const list = h('div.list'), go2 = h('button.btn', { onclick: run });
    const fill = () => {
      go2.textContent = chosen.size ? `Import ${plural(chosen.size, 'person', 'people')}` : 'Choose who to import';
      go2.disabled = !chosen.size;
      const q = query.trim().toLowerCase();
      list.replaceChildren(...[...updates, ...fresh].filter((f) => f.contact.name.toLowerCase().includes(q)).map((f) => h('label.row', null,
        h('input', { type: 'checkbox', checked: chosen.has(f), onchange: (e) => { if (e.target.checked) chosen.add(f); else chosen.delete(f); fill2(); } }),
        h('span.grow', null, f.contact.name, h('br'), h('span.soft.small', null, f.existing ? `Already saved. Adds ${f.adds.join(' and ')}.` : [f.contact.birthday && niceBirthday(f.contact.birthday), f.contact.work].filter(Boolean).join(' · ') || 'No birthday')))));
    };
    const fill2 = () => { go2.textContent = chosen.size ? `Import ${plural(chosen.size, 'person', 'people')}` : 'Choose who to import'; go2.disabled = !chosen.size; };
    function run() {
      const rows = [...chosen].map(({ contact: c, existing }) => (existing
        ? { ...store.person(existing.id), birthday: existing.birthday || c.birthday, work: existing.work || c.work }
        : { id: store.newId(), name: c.name, nicknames: c.nicknames, group, birthday: c.birthday, met: '', work: c.work, createdAt: Date.now() }));
      if (save({ people: rows })) { close(); go('#/people'); toast(`Imported ${plural(rows.length, 'person', 'people')}`); }
    }
    fill();
    const skipped = found.length - fresh.length - updates.length;
    return [
      h('p.soft', null, `${plural(fresh.length, 'new contact')} found.${skipped ? ` ${skipped} already saved.` : ''} Phone numbers and photos stay in Contacts.`),
      h('label.field', null, h('span', null, 'Put new people in'), h('select.input', { onchange: (e) => { group = e.target.value; } }, h('option', { value: '' }, 'No group'), Object.entries(GROUPS).map(([k, v]) => h('option', { value: k }, v)))),
      h('div.filters', null, h('button.pill', { onclick: () => { for (const f of fresh) if (f.contact.birthday) chosen.add(f); fill(); } }, 'Everyone with a birthday'), h('button.pill', { onclick: () => { for (const f of fresh) chosen.add(f); fill(); } }, 'Everyone'), h('button.pill', { onclick: () => { chosen.clear(); fill(); } }, 'Nobody')),
      h('label.field', null, h('input.input', { type: 'search', placeholder: 'Search contacts', 'aria-label': 'Search contacts', oninput: (e) => { query = e.target.value; fill(); } })),
      h('div.stack', null, go2, list),
    ];
  });
}

// ---------- settings ----------
const form = { repo: '', token: '' };
function syncPanel() {
  const cfg = store.syncSettings(), s = cloud.getStatus();
  const line = h(`p${s.state === 'error' ? '.error' : '.soft'}`, { role: 'status' }, { off: 'Notes are only on this device until you connect.', idle: 'Connected.', busy: 'Syncing', ok: 'Up to date.', error: s.message }[s.state]);
  if (cfg) return [h('p', null, cfg.repo), line, h('div.stack', null, h('button.btn', { disabled: s.state === 'busy', onclick: () => cloud.sync() }, 'Sync now'), h('button.btn.quiet', { onclick: async () => { form.repo = cfg.repo; if (notify.isOn() && !(await notify.turnOff())) { toast(notify.getStatus().error || 'Still busy. Try again in a moment.'); return; } cloud.disconnect(); } }, 'Disconnect this device'))];
  return [line,
    h('label.field', null, h('span', null, 'Private repo'), h('input.input', { value: form.repo, placeholder: 'yourname/oh-right-data', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', autocomplete: 'off', oninput: (e) => { form.repo = e.target.value; } })),
    h('label.field', null, h('span', null, 'Access key'), h('input.input', { type: 'password', value: form.token, placeholder: 'github_pat_…', autocomplete: 'off', oninput: (e) => { form.token = e.target.value; } })),
    h('div.stack', null, h('button.btn', { disabled: s.state === 'busy', onclick: async () => { document.activeElement?.blur(); if (await cloud.connect(form.repo, form.token)) { form.token = ''; toast('Connected and synced'); } render(); } }, 'Connect'))];
}
function notifyPanel() {
  const s = notify.getStatus(), error = s.error && h('p.error', { role: 'status' }, s.error);
  if (!notify.supported()) return [h('p.soft', null, 'On iPhone, notifications only work from the Home Screen icon, on iOS 16.4 or later. In Safari, tap Share, then Add to Home Screen, and open it from there.')];
  if (!cloud.isConnected()) return [h('p.soft', null, 'Get a morning notification with due follow-ups and your reminders for the day. Connect GitHub sync above first.')];
  if (notify.blocked()) return [h('p.error', null, 'Notifications are blocked. On iPhone, open Settings > Notifications > Oh Right! and allow them, then come back.')];
  if (!notify.isOn()) return [h('p.soft', null, 'Get a morning notification with due follow-ups and your reminders for the day. Names, notes and reminders can show on your lock screen.'), error,
    h('div.stack', null, h('button.btn', { disabled: s.busy, onclick: async () => { if (await notify.turnOn()) toast('Notifications are on'); } }, s.busy ? 'Setting up' : 'Turn on notifications'))];
  const todo = s.job === 'missing' || s.job === 'old', old = s.job === 'old';
  const copy = async () => { try { await navigator.clipboard.writeText(notify.jobFile()); toast('Copied'); } catch { toast("Couldn't copy."); } };
  return [
    h('p.soft', { role: 'status' }, old ? 'On, but alerts can come hours late. To fix that, copy the new job file, open the old one on GitHub, replace everything in it, and tap Commit changes. Then set up the timer in the setup guide.'
      : todo ? 'This phone is ready. Add the daily job to your private repo: open GitHub, then tap Commit changes. Then set up the timer in the setup guide.'
        : 'On, each morning. You hear about each follow-up once, and your reminders on the days you picked.'), error,
    h('div.stack', null,
      old && h('button.btn', { onclick: copy }, 'Copy the new job file'),
      todo && h('button.btn', { disabled: s.busy, onclick: openJob }, old ? 'Open the old file on GitHub' : 'Add the daily job on GitHub'),
      todo && !old && h('button.btn.quiet', { onclick: copy }, 'Copy the job file instead'),
      todo && h('button.btn.quiet', { disabled: s.busy, onclick: () => notify.check() }, old ? "I've replaced it" : "I've added it"),
      h('a.btn.quiet', { href: 'https://github.com/thebenana/oh-right#6-set-the-timer', target: '_blank', rel: 'noopener' }, 'Timer setup guide'),
      h('button.btn.quiet', { disabled: s.busy, onclick: () => notify.turnOff() }, 'Turn off on this device'))];
}
async function openJob() {
  try { const url = await notify.jobLink(); h('a', { href: url, target: '_blank', rel: 'noopener' }).click(); } catch (e) { toast(e.message); }
}
function settingsScreen() {
  return [
    h('h1', null, 'Settings'),
    h('h2', null, 'Import contacts'),
    h('p.soft', null, 'In Contacts, tap Lists, press and hold a list, then tap Export and save it to Files. Then choose that file here.'),
    h('div.stack', null, h('button.btn', { onclick: () => chooseFile('.vcf,text/vcard,text/x-vcard', importContacts) }, 'Choose contacts file')),
    h('h2', null, 'GitHub sync'), h('div', { id: 'sync' }, syncPanel()),
    h('h2', null, 'Notifications'), h('div', { id: 'notify' }, notifyPanel()),
    h('h2', null, 'Backup file'),
    h('p.soft', null, 'A copy of everything, for moving to another device without GitHub. Restoring adds to what is here.'),
    h('div.stack', null,
      h('button.btn.quiet', { onclick: saveBackup }, 'Save a backup'),
      h('button.btn.quiet', { onclick: () => chooseFile('.json,application/json', (t) => { let d; try { d = JSON.parse(t); } catch { /* below */ } if (!store.isValid(d)) { toast("That isn't an Oh Right! backup."); return; } try { store.mergeIn(d); cloud.syncSoon(); toast('Backup restored'); } catch { toast("Couldn't restore. This device is out of storage for the app."); } }) }, 'Restore a backup')),
  ];
}
async function saveBackup() {
  const file = new File([store.serialize(store.getState())], `oh-right-backup-${todayISO()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------- navigation ----------
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
let lastRoute = null;
function render() {
  const route = location.hash || '#/';
  const y = route === lastRoute ? $('#page').scrollTop : 0;
  const id = /^#\/person\/(.+)$/.exec(route)?.[1];
  const view = id ? personScreen(id) : route === '#/people' ? peopleScreen() : route === '#/reminders' ? remindersScreen() : route === '#/settings' ? settingsScreen() : homeScreen();
  $('#view').replaceChildren(...view.flat(9).filter(Boolean));
  const tab = id || route === '#/people' ? '#/people' : route === '#/settings' || route === '#/reminders' ? route : '#/';
  $('#tabs').replaceChildren(...[['#/', 'Jot'], ['#/people', 'People'], ['#/reminders', 'Reminders'], ['#/settings', 'Settings']].map(([k, v]) => h('button', { 'aria-current': k === tab && 'page', onclick: () => go(k) }, v)));
  $('#page').scrollTop = y;
  lastRoute = route;
}
// Redrawing would close the keyboard, so wait until typing stops.
const typing = () => document.activeElement?.matches('textarea, input:not([type=checkbox])');
let stale = false;
const refresh = () => { if (typing() || $('dialog')) stale = true; else { stale = false; render(); } };
addEventListener('focusout', () => setTimeout(() => { if (stale) refresh(); }, 400));
addEventListener('hashchange', render);
store.onChange(() => { index = null; refresh(); });
const redraw = (id, panel) => { const box = $(id); if (box && !typing()) box.replaceChildren(...panel().flat(9).filter(Boolean)); };
cloud.onStatus(() => { redraw('#sync', syncPanel); redraw('#notify', notifyPanel); });
notify.onStatus(() => redraw('#notify', notifyPanel));
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); }); // new day, new due dates

followKeyboard();
render();
cloud.sync();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => notify.check()).catch(() => {});
