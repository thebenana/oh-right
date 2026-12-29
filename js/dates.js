// Finds a date in a short note. No dependencies. All dates are local, as YYYY-MM-DD.

const pad = (n) => String(n).padStart(2, '0');
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monthEnd = (y, m) => new Date(y, m + 1, 0);

const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const monthIndex = (s) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(s.slice(0, 3).toLowerCase());
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY = 'sunday|monday|tuesday|wednesday|thursday|friday|saturday';
const NUMBER = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, 'a couple': 2, 'a couple of': 2, 'couple': 2, 'a few': 3 };
const PREP = 'in|by|until|till|this|next|early|mid|late|of|during|before|after|around|for|through|since';

const validDay = (m, d) => d >= 1 && d <= new Date(2024, m + 1, 0).getDate();

function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = b >> 2, e = b % 4;
  const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30;
  const i = c >> 2, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}
const HOLIDAYS = [
  [/\b(christmas|xmas|x-mas)\b/i, (y) => new Date(y, 11, 25)],
  [/\bnew year'?s?( eve| day)?\b/i, (y) => new Date(y, 0, 1)],
  [/\bhalloween\b/i, (y) => new Date(y, 9, 31)],
  [/\bvalentine'?s?( day)?\b/i, (y) => new Date(y, 1, 14)],
  [/\beaster\b/i, easter],
  [/\bthanksgiving\b/i, (y) => new Date(y, 10, 1 + ((11 - new Date(y, 10, 1).getDay()) % 7) + 21)],
];

/** Returns {start, end, index, length, month?, day?, year?} or null. `end` is the last day it could mean. */
export function findDate(input, now = new Date()) {
  const text = input.replace(/[’‘]/g, "'");
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const Y = today.getFullYear();
  const hit = (m, start, end = start, extra = {}) => ({ start: toISO(start), end: toISO(end), index: m.index, length: m[0].length, ...extra });
  // A date with no year means the next time it comes round.
  const roll = (mo, d1, d2, year) => {
    let y = year ?? Y;
    if (year === undefined && new Date(y, mo, d2) < today) y++;
    return [new Date(y, mo, d1), new Date(y, mo, d2)];
  };
  const year4 = (s) => (s === undefined ? undefined : s.length === 2 ? 2000 + +s : +s);
  let m;

  // May 5 / May 5th, 2027 / May 5-12
  m = new RegExp(`\\b(${MONTH})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?: ?(?:-|–|to) ?(\\d{1,2})(?:st|nd|rd|th)?)?(?!\\d|:)(?:,? (\\d{4}))?`, 'i').exec(text);
  if (m) {
    const mo = monthIndex(m[1]), d1 = +m[2], d2 = m[3] ? +m[3] : d1;
    if (validDay(mo, d1) && validDay(mo, d2) && d2 >= d1) {
      const [a, b] = roll(mo, d1, d2, year4(m[4]));
      return hit(m, a, b, { month: mo + 1, day: d1, year: year4(m[4]) });
    }
  }
  // 5 May / 5th of May
  m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTH})\\b(?:,? (\\d{4}))?`, 'i').exec(text);
  if (m && validDay(monthIndex(m[2]), +m[1])) {
    const mo = monthIndex(m[2]);
    const [a, b] = roll(mo, +m[1], +m[1], year4(m[3]));
    return hit(m, a, b, { month: mo + 1, day: +m[1], year: year4(m[3]) });
  }
  // 5/12 or 5/12/27 (month first)
  m = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/]| marathon)/.exec(text);
  if (m && +m[1] >= 1 && +m[1] <= 12 && validDay(m[1] - 1, +m[2])) {
    const [a, b] = roll(m[1] - 1, +m[2], +m[2], year4(m[3]));
    return hit(m, a, b, { month: +m[1], day: +m[2], year: year4(m[3]) });
  }
  if ((m = /\b(today|tonight|this (?:morning|afternoon|evening))\b/i.exec(text))) return hit(m, today);
  if ((m = /\b(?:day after tomorrow)\b/i.exec(text))) return hit(m, addDays(today, 2));
  if ((m = /\b(tomorrow|tmrw|tmr)\b/i.exec(text))) return hit(m, addDays(today, 1));

  if ((m = /\b(?:in|within) (a couple of|a couple|a few|an?|one|two|three|four|five|six|seven|eight|nine|ten|\d{1,3}) (day|week|month|year)s?\b/i.exec(text))) {
    const n = NUMBER[m[1].toLowerCase()] ?? +m[1], u = m[2].toLowerCase();
    const d = u === 'day' ? addDays(today, n) : u === 'week' ? addDays(today, 7 * n)
      : u === 'month' ? new Date(Y, today.getMonth() + n, Math.min(today.getDate(), monthEnd(Y, today.getMonth() + n).getDate()))
        : new Date(Y + n, today.getMonth(), today.getDate());
    return hit(m, d);
  }
  const fromMonday = (today.getDay() + 6) % 7;
  const nextMonday = addDays(today, 7 - fromMonday);
  if ((m = /\b(this|next|the) weekend\b/i.exec(text))) {
    const sat = /next/i.test(m[1]) ? addDays(nextMonday, 5) : addDays(today, today.getDay() === 0 ? -1 : 6 - today.getDay());
    return hit(m, sat, addDays(sat, 1));
  }
  m = new RegExp(`\\b(?:(this|next|on) )?(${WEEKDAY})\\b`, 'i').exec(text)
    || /\b(?:(this|next|on) )(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b/i.exec(text)
    || /(?<=\S )()(Sun|Mon|Tues?|Wed|Thu(?:rs?)?|Fri|Sat)\b/.exec(text);
  if (m) {
    const dow = DAYS.indexOf(m[2].slice(0, 3).toLowerCase());
    const d = /next/i.test(m[1] || '') ? addDays(nextMonday, (dow + 6) % 7) : addDays(today, ((dow - today.getDay() + 7) % 7) || 7);
    return hit(m, d);
  }
  if ((m = /\b(?:later )?this week\b/i.exec(text))) return hit(m, today, addDays(nextMonday, -1));
  if ((m = /\bnext week\b/i.exec(text))) return hit(m, nextMonday, addDays(nextMonday, 6));
  if ((m = /\b(?:(?:later )?this|end of (?:the|this)) month\b/i.exec(text))) return hit(m, today, monthEnd(Y, today.getMonth()));
  if ((m = /\bnext month\b/i.exec(text))) return hit(m, new Date(Y, today.getMonth() + 1, 1), monthEnd(Y, today.getMonth() + 1));
  if ((m = /\b(?:later this|end of (?:the|this)) year\b/i.exec(text))) return hit(m, today, new Date(Y, 11, 31));

  for (const [re, on] of HOLIDAYS) {
    if ((m = re.exec(text))) { let d = on(Y); if (d < today) d = on(Y + 1); return hit(m, d); }
  }
  // Month alone. "may" and "march" are also ordinary words, so lower case needs a word like "in" first.
  for (const mm of text.matchAll(new RegExp(`\\b(?:(${PREP})[ -])?(${MONTH})\\b(?: (\\d{4}))?`, 'gi'))) {
    const word = mm[2], lower = word === word.toLowerCase();
    if (!mm[1] && (mm.index === 0 || (lower && /^(may|march|mar|jan|dec|sep)$/.test(word)))) continue;
    const mo = monthIndex(word), q = (mm[1] || '').toLowerCase(), last = monthEnd(2024, mo).getDate();
    const [d1, d2] = q === 'early' ? [1, 10] : q === 'mid' ? [11, 20] : [q === 'late' ? 21 : 1, last];
    let y = mm[3] ? +mm[3] : Y;
    if (!mm[3] && new Date(y, mo, Math.min(d2, monthEnd(y, mo).getDate())) < today) y++;
    return hit(mm, new Date(y, mo, d1), new Date(y, mo, Math.min(d2, monthEnd(y, mo).getDate())));
  }
  if ((m = /\b(?:in|this|next|over|during|for)(?: the)? (spring|summer|fall|autumn|winter)\b/i.exec(text))) {
    const s = m[1].toLowerCase(), first = { spring: 2, summer: 5, fall: 8, autumn: 8, winter: 11 }[s];
    let y = Y;
    if (s === 'winter' && today.getMonth() < 2) y--;
    if (monthEnd(y, first + 2) < today) y++;
    return hit(m, new Date(y, first, 1), monthEnd(y, first + 2));
  }
  if ((m = /\bnext year\b/i.exec(text))) return hit(m, new Date(Y + 1, 0, 1), new Date(Y + 1, 11, 31));
  return null;
}

/** Days until a birthday {month, day} next comes round. Feb 29 counts as Mar 1 in other years. */
export function nextBirthday(b, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let d = new Date(today.getFullYear(), b.month - 1, b.day);
  if (d < today) d = new Date(today.getFullYear() + 1, b.month - 1, b.day);
  return { date: toISO(d), days: Math.round((d - today) / 864e5), turning: b.year ? d.getFullYear() - b.year : null };
}
