// Decides what to notify about. Birthdays are left out on purpose.
import { shortText } from '../js/parse.js';

const clip = (s, n = 110) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const listed = (rows, max = 4) => [...rows.slice(0, max), ...(rows.length > max ? [`and ${rows.length - max} more`] : [])].join('\n');

/** Every open follow-up that is due. The key changes when the date does, so "Later" notifies again. */
export function dueItems(data, today) {
  const out = [];
  for (const n of Object.values(data.notes)) {
    if (n.deleted) continue;
    n.items.forEach((item, i) => {
      const f = item.followUp, people = item.personIds.map((id) => data.people[id]).filter((p) => p && !p.deleted);
      if (f && !f.done && f.due <= today && people.length) out.push({ key: `${n.id}:${i}:${f.due}`, due: f.due, who: people.map((p) => p.name).join(' and '), text: shortText(item, people[0]) });
    });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.key.localeCompare(b.key));
}

export function compose(items) {
  const names = new Set(items.map((x) => x.who));
  if (names.size === 1) return { title: `Ask ${items[0].who}`, body: listed(items.map((x) => clip(x.text))) };
  return { title: `${items.length} things to ask about`, body: listed(items.map((x) => clip(`${x.who}: ${x.text}`))) };
}
