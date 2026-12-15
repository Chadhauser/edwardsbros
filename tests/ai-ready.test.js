// Tests for ai-ready.js. Run: node tests/ai-ready.test.js
// Fixture is INVENTED: no real firm, client or person.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const A = require('../ai-ready.js');

let pass = 0;
function t(name, fn) { fn(); pass++; console.log('PASS', name); }

const csv = fs.readFileSync(path.join(__dirname, 'fixtures', 'invented-customers.csv'), 'utf8');
const rows = A.parseCSV(csv);
const p = A.profile(rows);

t('1 parses 10 records and 5 columns', () => { assert.strictEqual(p.rows, 10); assert.strictEqual(p.columns, 5); });
t('2 finds 1 exact duplicate row', () => assert.strictEqual(p.exactDuplicates, 1));
t('3 finds 3 likely duplicates (Acme Ltd/Limited, Brook &/and, Echo x2)', () => assert.strictEqual(p.likelyDuplicates, 3));
t('4 counts 12 blank cells = 24%', () => { assert.strictEqual(p.blankCells, 12); assert.strictEqual(p.blankPct, 24); });
t('5 worst gap is Phone at 90%', () => { assert.strictEqual(p.gappyColumns[0].name, 'Phone'); assert.strictEqual(p.gappyColumns[0].blankPct, 90); });
t('6 finds 2 bad emails of 9', () => { assert.strictEqual(p.emailsChecked, 9); assert.strictEqual(p.emailsInvalid, 2); });
t('7 finds 1 bad postcode of 9', () => { assert.strictEqual(p.postcodesChecked, 9); assert.strictEqual(p.postcodesInvalid, 1); });
t('8 flags mixed date formats in "Date Added"', () => assert.deepStrictEqual(p.mixedDateColumns, ['Date Added']));
t('9 counts 1 stray space', () => assert.strictEqual(p.strayspaces, 1));
t('10 data score = 100-40-24-15-10-2 = 9', () => assert.strictEqual(p.score, 9));

const allYes = {}; A.QUESTIONS.forEach(q => allYes[q.id] = 'yes');
const allNo = {}; A.QUESTIONS.forEach(q => allNo[q.id] = 'no');
t('11 all safe answers score 100', () => assert.strictEqual(A.scoreAnswers(allYes).score, 100));
t('12 all unsafe answers score 0 with 10 fixes', () => { const s = A.scoreAnswers(allNo); assert.strictEqual(s.score, 0); assert.strictEqual(s.fails.length, 10); });
t('13 "not used" on the assistant question is left out, not marked down', () => {
  const a = Object.assign({}, allYes, { assistant: 'na' });
  assert.strictEqual(A.scoreAnswers(a).score, 100);
});
t('14 combined: data 9 + AI 100 = 55, "Nearly ready", 3 top fixes', () => {
  const c = A.combine(p, allYes);
  assert.strictEqual(c.overall, 55); assert.strictEqual(c.band, 'Nearly ready'); assert.strictEqual(c.topFixes.length, 3);
});
t('15 questions only (no file) still gives a score', () => {
  const c = A.combine(null, allNo); assert.strictEqual(c.overall, 0); assert.strictEqual(c.band, 'Not ready yet');
});
t('16 CSV edge cases: quotes, commas in quotes, BOM, CRLF, semicolons', () => {
  const r1 = A.parseCSV('﻿Name,Note\r\n"Smith, J","said ""hi"""\r\n');
  assert.deepStrictEqual(r1, [['Name', 'Note'], ['Smith, J', 'said "hi"']]);
  const r2 = A.parseCSV('Name;Town\nA;B\n\n');
  assert.deepStrictEqual(r2, [['Name', 'Town'], ['A', 'B']]);
});
t('17 header only is refused with a message', () => assert.strictEqual(A.profile([['Name']]).ok, false));
t('18 clean file scores 100', () => {
  const clean = A.parseCSV('Customer Name,Email\nAlpha,a@alpha.example\nBeta,b@beta.example\n');
  assert.strictEqual(A.profile(clean).score, 100);
});

console.log(`\n${pass} passed`);
