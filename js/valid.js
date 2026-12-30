// Checks that a file really is Oh Right! data. Used by the app and the daily job.
const isTable = (t) => t && typeof t === 'object' && !Array.isArray(t);
export function isValid(d) {
  return isTable(d) && isTable(d.people) && isTable(d.notes)
    && Object.values(d.people).every((p) => p && p.id && (p.deleted || typeof p.name === 'string'))
    && Object.values(d.notes).every((n) => n && n.id && (n.deleted || (typeof n.text === 'string' && Array.isArray(n.items))))
    && (d.todos === undefined || (isTable(d.todos) // files saved before todos existed have none
      && Object.values(d.todos).every((t) => t && t.id && (t.deleted || (typeof t.text === 'string' && Array.isArray(t.days))))));
}
