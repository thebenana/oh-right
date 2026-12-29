import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVCards, matchContacts, parseBirthday } from '../js/vcard.js';

const vcf = `BEGIN:VCARD\r\nVERSION:3.0\r\nN:Kim;Sarah;;;\r\nFN:Sarah Kim\r\nNICKNAME:Sar\r\nBDAY:1990-05-12\r\nORG:Acme\\, Inc;\r\nTITLE:Designer\r\nTEL;type=CELL:555-0100\r\nPHOTO;ENCODING=b:AAAA\r\n BBBB\r\nEND:VCARD\r
BEGIN:VCARD\r\nVERSION:3.0\r\nN:Torres;Mike;;;\r\nFN:Mike Torres\r\nitem1.BDAY;X-APPLE-OMIT-YEAR=1604;value=date:1604-03-09\r\nEND:VCARD\r
BEGIN:VCARD\r\nVERSION:3.0\r\nN:;;;;\r\nFN:Joe's Plumbing\r\nORG:Joe's Plumbing;\r\nX-ABShowAs:COMPANY\r\nEND:VCARD\r
BEGIN:VCARD\r\nVERSION:2.1\r\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:D=C3=ADaz;Jos=C3=A9;;;\r\nFN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Jos=C3=A9 D=C3=ADaz\r\nEND:VCARD\r\n`;

test('reads an iPhone export', () => {
  const c = parseVCards(vcf);
  assert.deepEqual(c.map((x) => x.name), ['Sarah Kim', 'Mike Torres', 'José Díaz']);
  assert.deepEqual(c[0].birthday, { month: 5, day: 12, year: 1990 });
  assert.deepEqual(c[1].birthday, { month: 3, day: 9, year: null });
  assert.equal(c[0].work, 'Designer, Acme, Inc');
  assert.deepEqual(c[0].nicknames, ['Sar']);
});
test('importing twice adds nobody twice', () => {
  const c = parseVCards(vcf), people = c.map((x, i) => ({ ...x, id: `p${i}` }));
  assert.ok(matchContacts(c, people).every((m) => m.existing && !m.adds.length));
});
test('a missing birthday is offered', () => assert.deepEqual(matchContacts(parseVCards(vcf), [{ id: 'a', name: 'sarah kim', work: 'x' }]).find((m) => m.existing).adds, ['birthday']));
test('same name, different birthday stays separate', () => assert.equal(matchContacts([{ name: 'Al Bo', birthday: { month: 1, day: 1 } }], [{ id: 'a', name: 'Al Bo', birthday: { month: 2, day: 2 } }])[0].existing, null));
test('birthday formats', () => {
  assert.deepEqual(parseBirthday('--0512'), { month: 5, day: 12, year: null });
  assert.deepEqual(parseBirthday('19900512'), { month: 5, day: 12, year: 1990 });
  assert.equal(parseBirthday('junk'), null);
});
