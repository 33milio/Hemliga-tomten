// Kör med: node tests/vcard.test.js
const assert = require('assert');
const { parse } = require('../vcard.js');

// vCard 2.1 som Android skapar, med quoted-printable och vikt rad.
const android = [
  'BEGIN:VCARD', 'VERSION:2.1',
  'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Str=C3=B6m;=C3=85sa;;;',
  'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=C3=85sa Str=C3=B6m',
  'TEL;CELL:070-123 45 67', 'TEL;HOME:08-123 456', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:2.1', 'N:Svensson;Erik;;;',
  'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=45=72=69=6B=20=53=76=65=6E=73=73=6F=6E=20=4C=C3=A5=6E=67=',
  '=6E=61=6D=6E', 'TEL;CELL;PREF:+46702222222', 'END:VCARD',
].join('\r\n');
assert.deepStrictEqual(parse(android), [
  { name: 'Åsa Ström', tels: ['070-123 45 67', '08-123 456'] },
  { name: 'Erik Svensson Långnamn', tels: ['+46702222222'] },
]);

// vCard 3.0/4.0 med vikt rad, item-prefix och bara N.
const v3 = [
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:Lisa', ' Larsson', 'item1.TEL;type=CELL:0703333333', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:4.0', 'N:Olsson;Olle;;;', 'TEL;VALUE=uri;TYPE=cell:tel:+46704444444', 'END:VCARD',
].join('\n');
assert.deepStrictEqual(parse(v3), [
  { name: 'LisaLarsson', tels: ['0703333333'] },
  { name: 'Olle Olsson', tels: ['+46704444444'] },
]);

assert.deepStrictEqual(parse(''), []);
assert.deepStrictEqual(parse('hej'), []);
console.log('vCard-tester gick igenom ✓');
