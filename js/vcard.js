// Reads the .vcf file that iPhone Contacts exports. Keeps only names, nicknames, birthdays and work.
import { fold } from './parse.js';

const unescape = (s) => s.replace(/\\n/gi, ' ').replace(/\\([,;:\\])/g, '$1').trim();
const splitOn = (s, ch) => s.split(new RegExp(`(?<!\\\\)${ch}`)).map(unescape);

function quotedPrintable(s, charset = 'utf-8') {
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9a-f]{2}$/i.test(s.slice(i + 1, i + 3))) { bytes.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(...new TextEncoder().encode(s[i]));
  }
  try { return new TextDecoder(charset).decode(new Uint8Array(bytes)); } catch { return s; }
}

export function parseBirthday(value, params = '') {
  const m = /^(\d{4}|--)-?(\d{2})-?(\d{2})/.exec(value.trim());
  if (!m) return null;
  const month = +m[2], day = +m[3];
  if (month < 1 || month > 12 || day < 1 || day > new Date(2024, month, 0).getDate()) return null;
  // iPhone writes 1604 when a birthday has no year.
  const omit = /X-APPLE-OMIT-YEAR=(\d{4})/i.exec(params)?.[1];
  const year = m[1] === '--' || m[1] === omit || +m[1] < 1800 ? null : +m[1];
  return { month, day, year };
}

export function parseVCards(source) {
  const text = source.replace(/\r\n?/g, '\n').replace(/=\n/g, (s, i, all) => {
    const line = all.slice(all.lastIndexOf('\n', i) + 1, i);
    return /QUOTED-PRINTABLE/i.test(line) ? '' : s;
  }).replace(/\n[ \t]/g, '');
  const out = [];
  let c = null;
  for (const line of text.split('\n')) {
    if (/^BEGIN:VCARD/i.test(line)) { c = { nicknames: [] }; continue; }
    if (!c) continue;
    if (/^END:VCARD/i.test(line)) {
      const name = (c.fn || c.n || '').replace(/\s+/g, ' ').trim();
      if (name && !c.company && (c.n || !c.org || fold(name) !== fold(c.org))) {
        out.push({ name, nicknames: c.nicknames, birthday: c.birthday || null, work: [c.title, c.org].filter(Boolean).join(', ') });
      }
      c = null;
      continue;
    }
    const colon = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    if (colon < 0) continue;
    const [rawKey, ...rest] = line.slice(0, colon).split(';');
    const key = rawKey.replace(/^[\w-]+\./, '').toUpperCase(), params = rest.join(';');
    let value = line.slice(colon + 1);
    if (/QUOTED-PRINTABLE/i.test(params)) value = quotedPrintable(value, /CHARSET=([\w-]+)/i.exec(params)?.[1]);
    if (key === 'FN') c.fn = unescape(value);
    else if (key === 'N') { const [last, first, mid] = splitOn(value, ';'); c.n = [first, mid, last].filter(Boolean).join(' '); }
    else if (key === 'NICKNAME') c.nicknames = splitOn(value, ',').filter(Boolean);
    else if (key === 'BDAY') c.birthday = parseBirthday(value, params);
    else if (key === 'ORG') c.org = splitOn(value, ';').filter(Boolean).join(', ');
    else if (key === 'TITLE') c.title = unescape(value);
    else if (key === 'X-ABSHOWAS' && /COMPANY/i.test(value)) c.company = true;
  }
  return out;
}

const sameDay = (a, b) => a.month === b.month && a.day === b.day;

/** Pairs each contact with someone already saved, so a second import adds nothing twice. */
export function matchContacts(contacts, people) {
  const seen = [];
  for (const c of contacts) {
    const same = (x) => fold(x.name) === fold(c.name) && !(x.birthday && c.birthday && !sameDay(x.birthday, c.birthday));
    const twin = seen.find((s) => same(s.contact));
    if (twin) {
      twin.contact.birthday ||= c.birthday;
      twin.contact.work ||= c.work;
      continue;
    }
    const existing = people.find((p) => !p.deleted && same(p)) || null;
    seen.push({ contact: { ...c }, existing });
  }
  for (const s of seen) {
    s.adds = s.existing ? [!s.existing.birthday && s.contact.birthday && 'birthday', !s.existing.work && s.contact.work && 'work'].filter(Boolean) : [];
  }
  return seen.sort((a, b) => a.contact.name.localeCompare(b.contact.name));
}
