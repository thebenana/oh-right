// Personal todos that repeat on chosen weekdays. Used by the app and the daily job.
// A todo is {id, text, days: [0-6, Sunday is 0], doneOn: the last date it was checked off, createdAt}.
import { fromISO } from './dates.js';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6], WEEKDAYS = [1, 2, 3, 4, 5];

export const isOnDay = (todo, iso) => todo.days.includes(fromISO(iso).getDay());

export function daysText(days) {
  const d = [...days].sort(), key = d.join('');
  if (key === '0123456') return 'Every day';
  if (key === '12345') return 'Weekdays';
  if (key === '06') return 'Weekends';
  return d.length === 1 ? `${DAYS[d[0]]}s` : d.map((x) => DAYS[x].slice(0, 3)).join(', ');
}
