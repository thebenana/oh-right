import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNote, buildIndex, shortText } from '../js/parse.js';
import { findDate, nextBirthday } from '../js/dates.js';

const now = new Date(2026, 11, 29, 14); // Tuesday
const people = [
  { id: 'sarah', name: 'Sarah Kim' }, { id: 'mike', name: 'Mike Torres' }, { id: 'mom', name: 'Linda Reyes', nicknames: ['Mom'] },
  { id: 'jen', name: 'Jen Park' }, { id: 'will', name: 'Will Stone' }, { id: 'april', name: 'April Lee' },
  { id: 'tom1', name: 'Tom Hall' }, { id: 'tom2', name: 'Tom Ortiz' }, { id: 'jose', name: 'José Díaz' },
];
const index = buildIndex(people);
const P = (t, o) => parseNote(t, index, { now, ...o });

// text, person, kind, due (null = no follow-up)
const one = [
  ['Sarah going to Portugal in May', 'sarah', 'plan', '2027-06-01'],
  ['Mike has a job interview Friday', 'mike', 'plan', '2027-01-02'],
  ['gave Mom a blue scarf for xmas', 'mom', 'gift', null],
  ['Jen hates cilantro', 'jen', 'dislike', null],
  ['Mike is looking for a new job', 'mike', 'plan', '2027-01-12'],
  ["Sarah's dad isn't doing well", 'sarah', 'note', null],
  ["! Sarah's dad isn't doing well", 'sarah', 'plan', '2027-01-12'],
  ['Will has surgery tomorrow', 'will', 'plan', '2026-12-31'],
  ['jen will be in town next week', 'jen', 'plan', '2027-01-11'],
  ['April starts a new job in April', 'april', 'plan', '2027-05-01'],
  ['Sarah went to Portugal in May', 'sarah', 'note', null],
  ['Mike got a new dog', 'mike', 'note', null],
  ['Mike has two kids', 'mike', 'fact', null],
  ['sarah loves going to concerts', 'sarah', 'like', null],
  ['Got Sarah a candle for her birthday', 'sarah', 'gift', null],
  ['got a mug for Mike', 'mike', 'gift', null],
  ["Got Mike's number", 'mike', 'note', null],
  ['Jen wants a new tent', 'jen', 'idea', null],
  ['Jen wants to learn guitar', 'jen', 'plan', '2027-01-12'],
  ['Mike works at Boeing', 'mike', 'fact', null],
  ['jose is allergic to peanuts', 'jose', 'dislike', null],
  ['Jen may move', 'jen', 'note', null],
  ['Mike plays tennis every Friday', 'mike', 'fact', null],
  ["Mike's birthday party Saturday", 'mike', 'plan', '2027-01-03'],
  ['Tom Ortiz is moving to Denver', 'tom2', 'plan', '2027-01-12'],
  ['Tom O hates olives', 'tom2', 'dislike', null],
  ['Jen hates cilantro, mushrooms, olives', 'jen', 'dislike', null],
  ['Jen doesn’t like wine', 'jen', 'dislike', null],
  ['Interview at Google for Mike, Friday', 'mike', 'plan', '2027-01-02'],
  ['Mike had surgery last week', 'mike', 'note', null],
  ['Sarah trip to Japan 3/10', 'sarah', 'plan', '2027-03-11'],
  ['Sarah flying to Rome May 5-12', 'sarah', 'plan', '2027-05-13'],
];
for (const [text, who, kind, due] of one) test(text, () => {
  const { items } = P(text);
  assert.equal(items.length, 1, JSON.stringify(items));
  assert.deepEqual(items[0].personIds, [who]);
  assert.equal(items[0].kind, kind);
  assert.equal(items[0].followUp?.due ?? null, due);
});

test('one messy note becomes three items', () => {
  const { items, text } = P('Sarah going to Portugal in May, hates cilantro, gave her the blue scarf for xmas');
  assert.deepEqual(items.map((i) => i.kind), ['plan', 'dislike', 'gift']);
  assert.ok(items.every((i) => i.personIds[0] === 'sarah'));
  assert.equal(text, 'Sarah going to Portugal in May, hates cilantro, gave her the blue scarf for xmas');
});
test('and-joined clauses split', () => assert.deepEqual(P('Jen loves hiking and hates cilantro').items.map((i) => i.kind), ['like', 'dislike']));
test('different people in one note', () => assert.deepEqual(P('Jen loves wine, Mike hates wine').items.map((i) => i.personIds[0]), ['jen', 'mike']));
test('two people share a plan', () => assert.deepEqual(P('Sarah and Mike are getting married in June').items[0].personIds, ['sarah', 'mike']));
test('three people in a list', () => assert.deepEqual(P('Sarah, Mike and Jen going to Rome in May').items[0].personIds, ['sarah', 'mike', 'jen']));
test('two Toms are not guessed', () => { const i = P('Tom hates olives').items[0]; assert.deepEqual(i.personIds, []); assert.deepEqual(i.candidates, ['tom1', 'tom2']); });
test('new person offered', () => assert.equal(P('Dave loves golf').newName, 'Dave'));
test('new unusual name offered', () => assert.equal(P('Ximena works at Intel').newName, 'Ximena'));
test('new person beats a later mention', () => { const r = P("Eric, tall guy from Jen's party, works in solar"); assert.equal(r.newName, 'Eric'); assert.deepEqual(r.items[0].personIds, []); });
test('new name after a verb', () => assert.equal(P('Met Priya Shah at the gym').newName, 'Priya Shah'));
test('no name, no guess', () => assert.equal(P('Need to buy milk').newName, null));
test('from a person page', () => assert.deepEqual(P('hates olives, moving in June', { personId: 'jen' }).items.map((i) => i.personIds[0]), ['jen', 'jen']));
test('birthday is read', () => assert.deepEqual(P("Sarah's birthday is May 5").items[0].birthday, { month: 5, day: 5, year: null }));
test('birthday with year', () => assert.deepEqual(P('Mike born 5/12/1990').items[0].birthday, { month: 5, day: 12, year: 1990 }));
test("a relative's birthday is not theirs", () => assert.equal(P("Sarah's daughter's birthday is May 5").items[0].birthday, undefined));
test('name dropped on their page', () => assert.equal(shortText({ text: 'Sarah going to Rome' }, people[0]), 'Going to Rome'));
test('empty', () => assert.deepEqual(P('  ').items, []));

const dates = [
  ['today', '2026-12-29'], ['this weekend', '2027-01-03'], ['next Friday', '2027-01-08'], ['Friday', '2027-01-01'], ['in 3 weeks', '2027-01-19'],
  ['in a month', '2027-01-29'], ['next month', '2027-01-31'], ['late March', '2027-03-31'], ['on Dec 30', '2026-12-30'], ['on Dec 1', '2027-12-01'],
  ['in February', '2027-02-28'], ['this summer', '2027-08-31'], ['at Thanksgiving', '2027-11-25'], ['at Easter', '2027-03-28'], ['5th of June', '2027-06-05'],
  ['in May 2028', '2028-05-31'], ['we may go', null], ['24/7', null], ['nothing', null], ['this winter', '2027-02-28'],
];
for (const [t, end] of dates) test(`date: ${t}`, () => assert.equal(findDate(t, now)?.end ?? null, end));
test('next birthday', () => {
  assert.deepEqual(nextBirthday({ month: 1, day: 2, year: 1990 }, now), { date: '2027-01-02', days: 4, turning: 37 });
  assert.equal(nextBirthday({ month: 12, day: 29 }, now).days, 0);
});
