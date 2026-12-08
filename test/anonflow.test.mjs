// Unit tests for AnonFlow: anonymization methods (consistency and what can or cannot be reversed),
// output handling ("New sheet" never touches an existing sheet; "Replace data" only runs on exactly
// what the user confirmed), validation, templates and history. Run against the gas-mock runtime.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const nyDate = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 5));
const sha256 = text => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex');

const COLUMNS = { Name: 0, Email: 1, Phone: 2, Age: 3, Salary: 4, Joined: 5, Code: 6, Notes: 7 };
const SALT_PROPERTY = 'anonflow_hash_salt';

function newRuntime(options = {}) {
  const rt = createAddonRuntime(SRC, {
    spreadsheet: {
      name: 'Staff',
      sheets: {
        People: [
          ['Name', 'Email', 'Phone', 'Age', 'Salary', 'Joined', 'Code', 'Notes'],
          ['Alice Johnson', 'alice@example.com', '(555) 123-4567', 34, 52000, nyDate(2020, 1, 15), "'007", "'=1+1"],
          ['Bob Smith', 'Bob@Example.com', '555-987-6543', 25, 61000.5, nyDate(2021, 6, 1), "'012", ''],
          [' alice JOHNSON ', 'carol@example.com', '+1 555 222 3333', 51, 99000, nyDate(2019, 3, 3), "'007", 'Prefers email'],
          ['Dan Brown', 'dan@example.org', '555.444.1111', 17, 1200, nyDate(2022, 9, 9), "'099", 'Part time'],
        ],
        Empty: [],
        HeaderOnly: [['A', 'B']],
      },
    },
    ...options,
  });
  rt.open('FULL');
  return rt;
}

const rule = (column, method, options = {}) => ({ enabled: true, columnIndex: COLUMNS[column], columnName: column, method, options });
const sheetIdOf = (rt, name) => rt.eval(`SpreadsheetApp.getActiveSpreadsheet().getSheetByName(${JSON.stringify(name)}).getSheetId()`);

function anonymize(rt, rules, sheetName = 'People') {
  const result = rt.callFromClient('anonymizeData', { sheetId: sheetIdOf(rt, sheetName), sheetName, outputOption: 'new_sheet', rules });
  assert.equal(result.success, true, result.error);
  return { result, rows: rt.values(result.targetSheet) };
}

// "Replace data" as the sidebar does it: prepare (which changes nothing), then send the confirmation back.
function replaceConfirmed(rt, rules, sheetName = 'People') {
  const config = { sheetId: sheetIdOf(rt, sheetName), sheetName, outputOption: 'replace', rules };
  const prepared = rt.callFromClient('prepareAnonymization', config);
  assert.equal(prepared.success, true, prepared.error);
  const result = rt.callFromClient('anonymizeData', { ...config, confirmation: prepared.confirmation });
  assert.equal(result.success, true, result.error);
  return { prepared, result, rows: rt.values(sheetName) };
}

const column = (rows, name) => rows.slice(1).map(row => row[COLUMNS[name]]);
const activate = (rt, name) => rt.eval(`SpreadsheetApp.getActiveSpreadsheet().getSheetByName('${name}').activate()`);
const setCell = (rt, sheet, a1, value) => rt.eval(`SpreadsheetApp.getActiveSpreadsheet().getSheetByName(${JSON.stringify(sheet)}).getRange(${JSON.stringify(a1)}).setValue(${JSON.stringify(value)})`);
const stored = rt => JSON.stringify([...rt.state.properties.document.entries(), ...rt.state.properties.user.entries()]);

test('menu, sidebar and the help dialog that explains what each method can and cannot undo', () => {
  const rt = newRuntime();
  assert.deepEqual(rt.menuItems(), [
    { caption: 'Open Anonymization Panel', functionName: 'showSidebar' },
    { caption: 'Help & About AnonFlow', functionName: 'showAbout' },
  ]);
  rt.call('showAbout');
  const help = rt.lastUi();
  assert.equal(help.type, 'modal');
  assert.equal(help.title, 'AnonFlow 1.1.0: help and about');
  assert.match(help.html, /Can it be reversed\?/);
  assert.match(help.html, /Version history/);
  assert.doesNotMatch(help.html, /without salt|MD5|Template-based/i, 'no unsalted hashing and no claims about features that do not exist');
  assert.doesNotMatch(help.html, /https?:\/\/(?!www\.w3\.org)/, 'the help loads nothing from the internet');
  rt.call('showSidebar');
  assert.equal(rt.lastUi().file, 'Sidebar');
  assert.equal(rt.lastUi().title, 'AnonFlow - Data Anonymization');
  assert.doesNotMatch(rt.lastUi().html, /fonts\.googleapis|<link /, 'the sidebar loads no external fonts or icons');

  const installed = newRuntime({ load: true });
  installed.call('onInstall', { authMode: 'FULL' });
  assert.equal(installed.menuItems().length, 2, 'onInstall builds the menu right away');
});

test('sheet analysis reaches the sidebar as plain data with detected types and suggestions', () => {
  const rt = newRuntime();
  const info = rt.callFromClient('getSheetInfo');
  assert.equal(rt.state.clientProblems.length, 0, 'no Date objects sent to the sidebar');
  assert.equal(info.sheetName, 'People');
  assert.equal(info.sheetId, sheetIdOf(rt, 'People'));
  assert.equal(info.numRows, 4);
  const byName = Object.fromEntries(info.columnInfo.map(c => [c.name, c]));
  assert.deepEqual(['Email', 'Phone', 'Age', 'Joined', 'Notes'].map(n => byName[n].type), ['email', 'phone', 'number', 'date', 'text']);
  assert.deepEqual(['Name', 'Email', 'Phone', 'Age'].map(n => byName[n].suggestedMethod), ['hash', 'mask', 'partial_mask', 'categorize']);
  assert.equal(byName.Notes.count, 3, 'blank cells are not counted');
  assert.equal(typeof byName.Joined.samples[0], 'string');

  activate(rt, 'Empty');
  assert.match(rt.callFromClient('getSheetInfo').error, /The sheet "Empty" is empty/);
  activate(rt, 'HeaderOnly');
  assert.equal(rt.callFromClient('getSheetInfo').numRows, 0);
  assert.match(rt.callFromClient('anonymizeData', { rules: [{ enabled: true, columnIndex: 0, method: 'hash' }] }).error, /no data rows/);
  assert.equal(rt.callFromClient('getSheetInfo', { sheetId: info.sheetId }).sheetName, 'People', 'the analyzed sheet is found by its ID');
});

test('hash: salted SHA-256, the same value gets the same code in every row, every run and the preview', () => {
  const rt = newRuntime();
  const first = column(anonymize(rt, [rule('Name', 'hash')]).rows, 'Name');
  const second = column(anonymize(rt, [rule('Name', 'hash')]).rows, 'Name');
  assert.deepEqual(first, second, 'a second run gives the same codes');
  assert.equal(first[0], first[2], '"Alice Johnson" and " alice JOHNSON " match when case and spaces are ignored');
  assert.notEqual(first[0], first[1]);
  assert.ok(first.every(code => /^[0-9a-f]{64}$/.test(code)), 'SHA-256 codes');
  const preview = rt.callFromClient('previewAnonymization', COLUMNS.Name, 'hash', {}, { sheetId: sheetIdOf(rt, 'People'), columnName: 'Name' });
  assert.deepEqual(preview.anonymized, first, 'the preview shows exactly what the sheet gets');

  const caseSensitive = column(anonymize(rt, [rule('Name', 'hash', { ignoreCase: false })]).rows, 'Name');
  assert.notEqual(caseSensitive[0], caseSensitive[2]);
});

test('salted hashes cannot be looked up: owner\'s construction sha256(salt|value), a salt per spreadsheet', () => {
  const rt = newRuntime();
  const codes = column(anonymize(rt, [rule('Email', 'hash')]).rows, 'Email');
  const emails = ['alice@example.com', 'bob@example.com', 'carol@example.com', 'dan@example.org'];
  emails.forEach((email, i) => {
    assert.notEqual(codes[i], sha256(email), 'not the plain SHA-256 that lookup tables contain');
    assert.notEqual(codes[i], md5(email));
  });
  const salt = rt.state.properties.document.get(SALT_PROPERTY);
  assert.ok(salt && salt.length >= 64, 'a long random secret salt is stored with the spreadsheet');
  assert.equal(codes[0], sha256(`${salt}|alice@example.com`), 'SHA-256 of salt, "|" and the trimmed, lower-case value');
  assert.equal(codes[1], sha256(`${salt}|bob@example.com`));
  anonymize(rt, [rule('Name', 'hash')]);
  assert.equal(rt.state.properties.document.get(SALT_PROPERTY), salt, 'the salt is created once and kept');

  const other = newRuntime();
  assert.notEqual(column(anonymize(other, [rule('Email', 'hash')]).rows, 'Email')[0], codes[0], 'another spreadsheet has another secret salt');

  // Version 1.0 rules: "no salt" no longer exists (always salted); MD5 is still honoured for old saved rules.
  const noSalt = column(anonymize(rt, [rule('Email', 'hash', { salt: 'none' })]).rows, 'Email');
  assert.deepEqual(noSalt, codes, 'an old "no salt" rule gets the secret salt, never the guessable plain hash');
  const old = column(anonymize(rt, [rule('Email', 'hash', { hashType: 'md5' })]).rows, 'Email');
  assert.equal(old[0], md5(`${salt}|alice@example.com`), 'an MD5 rule from an older template is salted too');
});

test('a custom salt reproduces the same codes in other spreadsheets', () => {
  const custom = { salt: 'custom', customSalt: 'correct horse battery staple' };
  const a = column(anonymize(newRuntime(), [rule('Email', 'hash', custom)]).rows, 'Email');
  const b = column(anonymize(newRuntime(), [rule('Email', 'hash', custom)]).rows, 'Email');
  assert.deepEqual(a, b);
  assert.equal(a[0], sha256('correct horse battery staple|alice@example.com'));
  const missing = newRuntime().callFromClient('anonymizeData', { rules: [rule('Email', 'hash', { salt: 'custom', customSalt: ' ' })] });
  assert.match(missing.error, /enter your own salt/);
});

test('dates are hashed by their date and time in the spreadsheet\'s time zone', () => {
  const rt = newRuntime();
  const ny = column(anonymize(rt, [rule('Joined', 'hash')]).rows, 'Joined')[0];
  const salt = rt.state.properties.document.get(SALT_PROPERTY);
  assert.equal(ny, sha256(`${salt}|2020-01-15t00:00:00`), 'midnight in New York, the spreadsheet\'s time zone');
  rt.eval("SpreadsheetApp.getActiveSpreadsheet().setSpreadsheetTimeZone('Asia/Tokyo')");
  assert.equal(column(anonymize(rt, [rule('Joined', 'hash')]).rows, 'Joined')[0], sha256(`${salt}|2020-01-15t14:00:00`));
});

test('mask and partial mask hide the configured characters and never reveal short values', () => {
  const rt = newRuntime({ spreadsheet: { name: 'M', sheets: { S: [['v'], ['bob@x.com'], ['Alice'], ['Alice Johnson'], ['abcd'], ['4111111111111111']] } } });
  const masked = rt.callFromClient('anonymizeData', { rules: [{ enabled: true, columnIndex: 0, method: 'mask', options: { maskPattern: '###' } }] });
  assert.deepEqual(rt.values(masked.targetSheet).slice(1).map(r => r[0]), ['b###@x.com', 'A###', 'Al###on', '###', '41###11']);
  assert.equal(rt.sheetNames().indexOf(masked.targetSheet), 1, 'without a sheet the active sheet "S" was used');
  const partial = keep => rt.callFromClient('previewAnonymization', 0, 'partial_mask', keep, 'S').anonymized;
  assert.deepEqual(partial({ keepStart: 0, keepEnd: 4 }), ['*****.com', '****lice', '*********nson', '****', '************1111']);
  assert.deepEqual(partial({ keepStart: 3, keepEnd: 0 }).slice(1, 3), ['Ali****', 'Ali**********'], 'at least 4 stars, so short values do not reveal their length');
  assert.deepEqual(partial({}).slice(3), ['****', '41************11'], 'default: keep 2 and 2');
  assert.match(rt.callFromClient('previewAnonymization', 0, 'partial_mask', { keepStart: -1 }, 'S').error, /whole number from 0 to 20/);
  assert.match(rt.callFromClient('previewAnonymization', 0, 'mask', {}, 'Gone').error, /"Gone" was not found/);
});

test('scramble keeps the values but moves them, and stores no way back', () => {
  const values = Array.from({ length: 40 }, (_, i) => `Person ${i + 1}`);
  const rt = newRuntime({ spreadsheet: { name: 'S', sheets: { S: [['Name', 'Row']].concat(values.map((v, i) => [v, i + 1])) } } });
  const { result, rows } = anonymize(rt, [{ enabled: true, columnIndex: 0, columnName: 'Name', method: 'scramble' }], 'S');
  const scrambled = rows.slice(1).map(r => r[0]);
  assert.deepEqual([...scrambled].sort(), [...values].sort(), 'the same values');
  assert.notDeepEqual(scrambled, values, 'in a different order');
  assert.deepEqual(rows.slice(1).map(r => r[1]), values.map((v, i) => i + 1), 'other columns stay in place');
  assert.equal(rows[0][0], 'Name');
  assert.ok(!stored(rt).includes('Person 1"'), 'no mapping kept in the add-on settings');
  assert.equal(result.processedColumns, 1);
  const preview = rt.callFromClient('previewAnonymization', 0, 'scramble', {}, 'S');
  assert.equal(preview.note, 'Scrambling is random: this is one possible order.');
});

test('numbered replacement: same value, same label; no mapping is kept', () => {
  const rt = newRuntime();
  const labels = column(anonymize(rt, [rule('Name', 'replace', { replacement: 'Participant', numbered: true })]).rows, 'Name');
  assert.equal(labels[0], labels[2], 'the same person (ignoring case and spaces) gets the same label');
  assert.equal(new Set(labels).size, 3);
  assert.deepEqual([...new Set(labels)].sort(), ['Participant 1', 'Participant 2', 'Participant 3']);
  const fixed = column(anonymize(rt, [rule('Name', 'replace', {})]).rows, 'Name');
  assert.deepEqual(fixed, ['ANONYMIZED', 'ANONYMIZED', 'ANONYMIZED', 'ANONYMIZED']);
  assert.ok(!/alice|bob smith/i.test(stored(rt)), 'no names are stored anywhere by the add-on');
  assert.match(rt.callFromClient('previewAnonymization', COLUMNS.Name, 'replace', { numbered: true }, 'People').note, /random order/);
});

test('categorize: the user\'s ranges and groups, and stable labels for plain categories (no random picks)', () => {
  const rt = newRuntime();
  const categoriesText = '0-17: Minor\n18-25: 18-25\n26-50.5: 26-50\nSales team: Bob Smith, dan brown';
  const run = () => anonymize(rt, [
    rule('Age', 'categorize', { categoriesText, otherLabel: 'Senior' }),
    rule('Name', 'categorize', { categoriesText, otherLabel: 'Not listed' }),
  ]).rows;
  const rows = run();
  assert.deepEqual(column(rows, 'Age'), ['26-50', '18-25', 'Senior', 'Minor'], 'both range ends are included; 51 is outside every range');
  assert.deepEqual(column(rows, 'Name'), ['Not listed', 'Sales team', 'Not listed', 'Sales team'], 'text groups ignore upper/lower case');
  assert.deepEqual(run(), rows, 'the same input always gives the same category');

  // Owner's feature: text is spread over plain labels deterministically (same text, same label).
  const plain = '-10--1: Negative\nGroup A\nGroup B\nGroup C';
  const labelled = () => column(anonymize(rt, [rule('Name', 'categorize', { categoriesText: plain })]).rows, 'Name');
  const names = labelled();
  assert.ok(names.every(label => ['Group A', 'Group B', 'Group C'].includes(label)));
  assert.equal(names[0], names[2], '"Alice Johnson" and " alice JOHNSON " get the same label');
  assert.deepEqual(labelled(), names, 'and the same labels on every run');
  assert.deepEqual(column(anonymize(rt, [rule('Age', 'categorize', { categoriesText: plain })]).rows, 'Age'), ['Other', 'Other', 'Other', 'Other'],
    'numbers outside the ranges are not spread over text labels');

  // Owner's version: only real numbers were compared with the ranges; other values got a label picked
  // by hash from all categories, so "34" stored as text (as after a CSV import) could become "50+".
  const imported = newRuntime({ spreadsheet: { name: 'I', sheets: { S: [['Age'], ["'34"], ['unknown'], ['1,000'], [17]] } } });
  const ages = anonymize(imported, [{ enabled: true, columnIndex: 0, columnName: 'Age', method: 'categorize', options: { categoriesText: '18-25: 18-25\n26-35: 26-35\n36-50: 36-50\n51-100: 50+\n101-5000: Over 100' } }], 'S').rows;
  assert.deepEqual(ages.slice(1).map(r => r[0]), ['26-35', 'Other', 'Over 100', 'Other'], 'numbers stored as text use the ranges; other text gets "Other"');

  const bad = rt.callFromClient('anonymizeData', { rules: [rule('Age', 'categorize', { categoriesText: 'Young:' })] });
  assert.match(bad.error, /"Young:" is not a category/);
  assert.match(rt.callFromClient('anonymizeData', { rules: [rule('Age', 'categorize', {})] }).error, /enter at least one category/);
  assert.match(rt.callFromClient('anonymizeData', { rules: [rule('Age', 'categorize', { categoriesText: '30-20: Odd' })] }).error, /must not be larger/);
});

test('"New sheet" keeps untouched columns exactly, never changes the original, and never reuses a sheet', () => {
  const rt = newRuntime();
  const before = rt.values('People');
  const { result, rows } = anonymize(rt, [rule('Name', 'hash'), rule('Email', 'mask')]);
  assert.equal(result.targetSheet, 'People (anonymized)');
  assert.deepEqual(rt.values('People'), before, 'original untouched');
  assert.deepEqual(rows[0], before[0], 'headers kept');
  assert.ok(rows[1][COLUMNS.Joined] instanceof Date, 'dates stay dates');
  assert.equal(rows[1][COLUMNS.Joined].getTime(), before[1][COLUMNS.Joined].getTime());
  assert.equal(rows[1][COLUMNS.Code], '007', 'text that looks like a number stays text');
  assert.equal(rows[1][COLUMNS.Notes], '=1+1', 'text that looks like a formula stays text');
  assert.equal(rt.formulas(result.targetSheet).length, 0);
  assert.equal(rows[2][COLUMNS.Salary], 61000.5);
  assert.equal(anonymize(rt, [rule('Name', 'hash')]).result.targetSheet, 'People (anonymized) 2');
});

test('a sheet the add-on did not create is never cleared or overwritten, even with the output\'s name', () => {
  const rt = newRuntime();
  rt.setValues('People (anonymized)', [['My own notes'], ['keep me']]);
  const { result } = anonymize(rt, [rule('Name', 'hash')]);
  assert.equal(result.targetSheet, 'People (anonymized) 2');
  assert.deepEqual(rt.values('People (anonymized)'), [['My own notes'], ['keep me']]);
});

test('the analyzed sheet is used by its ID, even after the output sheet becomes the active sheet', () => {
  const rt = newRuntime();
  const info = rt.callFromClient('getSheetInfo');
  const config = { sheetId: info.sheetId, sheetName: info.sheetName, outputOption: 'new_sheet', rules: [rule('Name', 'hash')] };
  assert.equal(rt.callFromClient('anonymizeData', config).targetSheet, 'People (anonymized)');
  assert.equal(rt.eval('SpreadsheetApp.getActiveSheet().getName()'), 'People (anonymized)');
  assert.equal(rt.callFromClient('anonymizeData', config).targetSheet, 'People (anonymized) 2', 'not "People (anonymized) (anonymized)"');
  const [entry] = rt.callFromClient('getAuditLogs');
  assert.deepEqual([entry.sheetName, entry.targetSheet], ['People', 'People (anonymized) 2'], 'the history names the source sheet, not the output');

  const headerOnly = sheetIdOf(rt, 'HeaderOnly');
  rt.eval("var s = SpreadsheetApp.getActiveSpreadsheet(); s.deleteSheet(s.getSheetByName('HeaderOnly'))");
  assert.match(rt.callFromClient('anonymizeData', { ...config, sheetId: headerOnly, sheetName: 'HeaderOnly' }).error, /"HeaderOnly"\) no longer exists/);
});

test('rules are checked against the current headers: a moved column is refused, nothing is written', () => {
  const rt = newRuntime();
  const sheetId = sheetIdOf(rt, 'People');
  rt.eval("SpreadsheetApp.getActiveSpreadsheet().getSheetByName('People').insertColumnBefore(1)");
  const before = rt.values('People');
  const result = rt.callFromClient('anonymizeData', { sheetId, sheetName: 'People', outputOption: 'new_sheet', rules: [rule('Email', 'mask')] });
  assert.equal(result.success, false);
  assert.match(result.error, /Rule 1: column B is now "Name", not "Email".*Nothing was changed/);
  assert.deepEqual(rt.sheetNames(), ['People', 'Empty', 'HeaderOnly']);
  assert.deepEqual(rt.values('People'), before);
  const preview = rt.callFromClient('previewAnonymization', COLUMNS.Email, 'mask', {}, { sheetId, columnName: 'Email' });
  assert.match(preview.error, /now "Name", not "Email"/, 'the preview checks the header too');
});

test('"Replace data" needs a confirmation of exactly what changes; prepareAnonymization changes nothing', () => {
  const rt = newRuntime();
  rt.eval("var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('People'); s.getRange('I1').setValue('Name length'); s.getRange('I2:I5').setFormula('=LEN(A2)')");
  const before = rt.values('People');
  const formulasBefore = rt.formulas('People');
  const sheetId = sheetIdOf(rt, 'People');
  const rules = [rule('Phone', 'partial_mask', { keepStart: 0, keepEnd: 4 })];
  const config = { sheetId, sheetName: 'People', outputOption: 'replace', rules };

  const refused = rt.callFromClient('anonymizeData', config);
  assert.equal(refused.success, false);
  assert.match(refused.error, /only runs after you confirm.*Nothing was changed/);
  assert.match(rt.callFromClient('anonymizeData', { ...config, confirmation: { sheetId, rows: 4 } }).error, /only runs after you confirm/, 'a made-up confirmation is refused');

  const prepared = rt.callFromClient('prepareAnonymization', config);
  assert.equal(prepared.success, true);
  assert.equal(prepared.rows, 4);
  assert.deepEqual(prepared.columns, ['Phone (column C): Partial mask']);
  assert.match(prepared.message, /Replace the original values in 1 column of "People", rows 2 to 5 \(4 rows\)\?.*cannot undo.*Version history/);
  assert.deepEqual(rt.values('People'), before, 'nothing changed by preparing');
  assert.deepEqual(rt.sheetNames(), ['People', 'Empty', 'HeaderOnly']);
  assert.deepEqual(rt.callFromClient('getAuditLogs'), []);
  assert.equal(rt.state.clientProblems.length, 0);

  const done = rt.callFromClient('anonymizeData', { ...config, confirmation: prepared.confirmation });
  assert.equal(done.success, true, done.error);
  const rows = rt.values('People');
  assert.deepEqual(column(rows, 'Phone'), ['**********4567', '********6543', '***********3333', '********1111']);
  assert.equal(rows[0][COLUMNS.Phone], 'Phone', 'the header row is not changed');
  rows.forEach((row, r) => row.forEach((value, c) => {
    if (c !== COLUMNS.Phone) assert.deepEqual(value, before[r][c], `cell ${r + 1}:${c + 1} unchanged`);
  }));
  assert.deepEqual(rt.formulas('People'), formulasBefore, 'formulas in other columns are kept');
  assert.deepEqual(rt.sheetNames(), ['People', 'Empty', 'HeaderOnly'], 'no sheet is created');
  const [entry] = rt.callFromClient('getAuditLogs');
  assert.deepEqual([entry.sheetName, entry.outputOption], ['People', 'replace']);
});

test('"Replace data" is refused when the sheet or the rules changed after the confirmation', () => {
  const cases = [
    ['a row was added', (rt, config) => { setCell(rt, 'People', 'A6', 'Eve Adams'); return config; }, /now has 5 data rows/],
    ['a row was removed', (rt, config) => { rt.eval("SpreadsheetApp.getActiveSpreadsheet().getSheetByName('People').deleteRow(5)"); return config; }, /now has 3 data rows/],
    ['a column was inserted', (rt, config) => { rt.eval("SpreadsheetApp.getActiveSpreadsheet().getSheetByName('People').insertColumnBefore(2)"); return config; }, /column C is now "Email", not "Phone"/],
    ['the header was renamed', (rt, config) => { setCell(rt, 'People', 'C1', 'Mobile'); return config; }, /column C is now "Mobile"/],
    ['an option changed', (rt, config) => ({ ...config, rules: [rule('Phone', 'partial_mask', { keepStart: 0, keepEnd: 8 })] }), /or the rules changed/],
    ['a rule was added', (rt, config) => ({ ...config, rules: [...config.rules, rule('Name', 'hash')] }), /or the rules changed/],
    ['another sheet', (rt, config) => {
      rt.setValues('Copy', rt.values('People'));
      return { ...config, sheetId: sheetIdOf(rt, 'Copy'), sheetName: 'Copy' };
    }, /"Copy" or the rules changed/],
  ];
  for (const [what, change, message] of cases) {
    const rt = newRuntime();
    const config = { sheetId: sheetIdOf(rt, 'People'), sheetName: 'People', outputOption: 'replace', rules: [rule('Phone', 'partial_mask', { keepStart: 0, keepEnd: 4 })] };
    const prepared = rt.callFromClient('prepareAnonymization', config);
    const changed = change(rt, config);
    const before = rt.sheetNames().map(name => rt.values(name));
    const result = rt.callFromClient('anonymizeData', { ...changed, confirmation: prepared.confirmation });
    assert.equal(result.success, false, `${what}: refused`);
    assert.match(result.error, message, what);
    assert.match(result.error, /Nothing was changed/, what);
    assert.deepEqual(rt.sheetNames().map(name => rt.values(name)), before, `${what}: nothing was written`);
    assert.deepEqual(rt.callFromClient('getAuditLogs'), [], `${what}: no history entry`);
  }
});

test('output that looks like a formula is written as text, in a new sheet and when replacing', () => {
  const rt = newRuntime({ spreadsheet: { name: 'F', sheets: { S: [['Code', 'Note'], ['abcd', 'x'], ['efgh', 'y']] } } });
  const rules = [
    { enabled: true, columnIndex: 0, columnName: 'Code', method: 'mask', options: { maskPattern: '=1+1' } },
    { enabled: true, columnIndex: 1, columnName: 'Note', method: 'replace', options: { replacement: '=IMPORTXML("http://x","//a")' } },
  ];
  const { result, rows } = anonymize(rt, rules, 'S');
  assert.deepEqual(rows.slice(1), [['=1+1', '=IMPORTXML("http://x","//a")'], ['=1+1', '=IMPORTXML("http://x","//a")']]);
  assert.equal(rt.formulas(result.targetSheet).length, 0);
  replaceConfirmed(rt, rules, 'S');
  assert.equal(rt.formulas('S').length, 0);
  assert.equal(rt.values('S')[1][0], '=1+1');
});

test('invalid configurations are rejected with clear messages and nothing is written', () => {
  const rt = newRuntime();
  const cases = [
    [{ rules: [] }, /Add at least one/],
    [{ rules: [{ ...rule('Name', 'hash'), enabled: false }] }, /Enable at least one/],
    [{ rules: [{ enabled: true, columnIndex: -1, method: 'hash' }] }, /Rule 1: choose a column/],
    [{ rules: [{ enabled: true, columnIndex: 12, method: 'hash' }] }, /no column M/],
    [{ rules: [rule('Name', 'shred')] }, /choose an anonymization method/],
    [{ rules: [rule('Name', 'hash'), rule('Name', 'mask')] }, /"Name" has more than one rule/],
    [{ rules: [rule('Name', 'mask', { maskPattern: 'x'.repeat(21) })] }, /20 characters or fewer/],
    [{ rules: [rule('Name', 'replace', { replacement: 'x'.repeat(101) })] }, /100 characters or fewer/],
    [{ rules: [{ ...rule('Name', 'hash'), columnName: 'Email' }] }, /column A is now "Name", not "Email"/],
  ];
  for (const [config, message] of cases) {
    const result = rt.callFromClient('anonymizeData', config);
    assert.equal(result.success, false);
    assert.match(result.error, message);
  }
  assert.deepEqual(rt.sheetNames(), ['People', 'Empty', 'HeaderOnly']);
  assert.deepEqual(rt.callFromClient('getAuditLogs'), []);
});

test('the history records runs without data values and stays within the storage limit', () => {
  const rt = newRuntime();
  anonymize(rt, [rule('Name', 'hash'), rule('Email', 'mask')]);
  const [entry] = rt.callFromClient('getAuditLogs');
  assert.deepEqual([entry.sheetName, entry.targetSheet, entry.outputOption], ['People', 'People (anonymized)', 'new_sheet']);
  assert.equal(entry.records, 4);
  assert.deepEqual(entry.rules, [{ column: 'Name', method: 'hash' }, { column: 'Email', method: 'mask' }]);
  assert.match(entry.timestamp, /^[A-Z][a-z]{2} \d{1,2}, \d{4} \d{1,2}:\d{2} [AP]M$/);
  assert.ok(!/alice|example\.com/i.test(rt.state.properties.document.get('ANONFLOW_LOGS')), 'no data values in the history');
  // One property holds at most 9 KB: the owner's version kept 100 entries, so after about 40 runs
  // setProperty failed and new runs were no longer recorded. Old entries are now dropped instead.
  for (let i = 0; i < 120; i++) {
    rt.call('saveAnonymizationLog_', `Sheet ${i}`, 'Target', false, [{ columnName: 'Column', method: 'hash' }], 10);
    const raw = rt.state.properties.document.get('ANONFLOW_LOGS');
    assert.ok(Buffer.byteLength(raw) <= 8500, 'the history fits in one property');
    assert.equal(JSON.parse(raw).at(-1).sheetName, `Sheet ${i}`, 'every run is recorded');
  }
  assert.ok(JSON.parse(rt.state.properties.document.get('ANONFLOW_LOGS')).length <= 100, 'and at most the owner\'s 100 entries');
  rt.call('saveAnonymizationLog_', 'A sheet with a long name '.repeat(3), 'Target', false, [{ columnName: 'Column with a long header name', method: 'hash' }], 10);
  assert.equal(rt.callFromClient('getAuditLogs')[0].sheetName.startsWith('A sheet'), true, 'newest first');
  assert.throws(() => rt.callFromClient('saveAnonymizationLog_', 'Forged', 'Target', false, [], 1), /not a function/,
    'the sidebar cannot write history entries');
});

test('predefined templates (owner\'s): PII with the owner\'s age groups, Financial bands, Research needs categories', () => {
  const rt = newRuntime();
  const list = rt.callFromClient('getAnonymizationTemplates');
  assert.deepEqual(list.map(t => t.id), ['pii', 'financial', 'research']);
  assert.equal(rt.state.clientProblems.length, 0, 'no regular expressions sent to the sidebar');

  const pii = rt.callFromClient('getTemplateRules', { type: 'predefined', id: 'pii', sheetId: sheetIdOf(rt, 'People') });
  assert.equal(pii.success, true);
  assert.deepEqual(pii.rules.map(r => [r.columnName, r.method]), [['Name', 'hash'], ['Email', 'mask'], ['Phone', 'partial_mask'], ['Age', 'categorize']]);
  assert.deepEqual(pii.unmatched, []);
  assert.equal(pii.rules[3].options.categoriesText, '18-25: 18-25\n26-35: 26-35\n36-50: 36-50\n51-100: 50+');
  const output = anonymize(rt, pii.rules.map(r => ({ ...r, enabled: true }))).rows;
  assert.deepEqual(column(output, 'Age'), ['26-35', '18-25', '50+', 'Other']);
  assert.equal(column(output, 'Phone')[0], '(5**********67', 'keeps 2 characters at each end');
  assert.match(column(output, 'Name')[0], /^[0-9a-f]{64}$/);

  const money = newRuntime({ spreadsheet: { name: 'Bank', sheets: { Accounts: [['Account', 'Card', 'Amount'], ['GB29 NWBK 6016', '4111111111111111', 999.99], ['DE89 3704 0044', '5500000000000004', 1000.5], ['FR14 2004 1010', '340000000000009', 250000]] } } });
  const financial = money.callFromClient('getTemplateRules', { type: 'predefined', id: 'financial' });
  assert.deepEqual(financial.rules.map(r => [r.columnName, r.method]), [['Account', 'hash'], ['Card', 'partial_mask'], ['Amount', 'categorize']]);
  const banded = anonymize(money, financial.rules.map(r => ({ ...r, enabled: true })), 'Accounts').rows;
  assert.deepEqual(banded.slice(1).map(r => r[2]), ['Low', 'Medium', 'Other'], 'amounts with cents fall in a band');
  assert.deepEqual(banded.slice(1).map(r => r[1]), ['4111********1111', '5500********0004', '3400*******0009']);

  const survey = newRuntime({ spreadsheet: { name: 'Survey', sheets: { Answers: [['Participant', 'Name', 'Response'], ['P-1', 'Ann', 'Yes'], ['P-2', 'Ben', 'No']] } } });
  const research = survey.callFromClient('getTemplateRules', { type: 'predefined', id: 'research' });
  assert.deepEqual(research.rules.map(r => [r.columnName, r.method]), [['Participant', 'scramble'], ['Name', 'replace'], ['Response', 'categorize']]);
  assert.equal(research.rules[1].options.replacement, 'PARTICIPANT');
  const refused = survey.callFromClient('anonymizeData', { outputOption: 'new_sheet', rules: research.rules.map(r => ({ ...r, enabled: true })) });
  assert.match(refused.error, /Rule 3: enter at least one category/, 'no made-up "Category A" labels');
  const unmatched = survey.callFromClient('getTemplateRules', { type: 'predefined', id: 'financial' });
  assert.deepEqual(unmatched.unmatched, ['Hash account numbers', 'Mask card numbers', 'Categorize amounts']);
  assert.ok(unmatched.rules.every(r => r.columnIndex === -1));
});

test('saved templates are stored per user, re-applied by column name, and can be deleted', () => {
  const rt = newRuntime();
  const saved = rt.callFromClient('saveAnonymizationTemplate', {
    name: 'HR export',
    description: 'Monthly',
    rules: [rule('Email', 'hash', { salt: 'custom', customSalt: 'team secret' }), rule('Salary', 'categorize', { categoriesText: '0-60000: Band A\n60000.01-1000000: Band B' })],
  });
  assert.equal(saved.success, true);
  assert.ok([...rt.state.properties.user.keys()].some(k => k.startsWith('ANONFLOW_TEMPLATE_')), 'stored in the user\'s properties');
  const [listed] = rt.callFromClient('getUserTemplates');
  assert.deepEqual([listed.name, listed.description, listed.ruleCount], ['HR export', 'Monthly', 2]);
  assert.match(listed.created, /^[A-Z][a-z]{2} \d{1,2}, \d{4}/);
  assert.equal(rt.state.clientProblems.length, 0);

  // Columns are found by name, wherever they are now.
  rt.eval("SpreadsheetApp.getActiveSpreadsheet().getSheetByName('People').insertColumnBefore(1)");
  const applied = rt.callFromClient('getTemplateRules', { type: 'user', id: listed.id, sheetName: 'People' });
  assert.deepEqual(applied.rules.map(r => [r.columnIndex, r.columnName, r.method]), [[COLUMNS.Email + 1, 'Email', 'hash'], [COLUMNS.Salary + 1, 'Salary', 'categorize']]);
  assert.equal(applied.rules[0].options.customSalt, 'team secret');
  assert.equal(applied.rules[1].options.categoriesText, '0-60000: Band A\n60000.01-1000000: Band B');
  assert.equal(rt.callFromClient('deleteTemplate', listed.id).success, true);
  assert.deepEqual(rt.callFromClient('getUserTemplates'), []);
  assert.match(rt.callFromClient('deleteTemplate', listed.id).error, /not found/);
  assert.match(rt.callFromClient('saveAnonymizationTemplate', { name: '', rules: [rule('Name', 'hash')] }).error, /template name/);
  assert.match(rt.callFromClient('saveAnonymizationTemplate', { name: 'Bad', rules: [rule('Age', 'categorize', { categoriesText: 'x:' })] }).error, /is not a category/);
});

test('templates saved by version 1.0 in the spreadsheet are still listed, applied and deletable', () => {
  const rt = newRuntime();
  const legacy = [{
    name: 'Old PII',
    description: 'From 1.0',
    id: '1700000000000',
    created: '2025-01-02T10:00:00.000Z',
    rules: [
      { id: 1, enabled: true, columnIndex: 0, columnName: 'Name', method: 'hash', options: { hashType: 'md5' } },
      { id: 2, enabled: true, columnIndex: 3, columnName: 'Age', method: 'categorize', options: { categories: [{ min: 18, max: 30, label: 'Young' }, { min: null, max: null, label: 'Bucket' }] } },
    ],
  }];
  rt.state.properties.document.set('ANONFLOW_TEMPLATES', JSON.stringify(legacy));
  const [listed] = rt.callFromClient('getUserTemplates');
  assert.deepEqual([listed.id, listed.name, listed.ruleCount], ['1700000000000', 'Old PII', 2]);
  const applied = rt.callFromClient('getTemplateRules', { type: 'user', id: '1700000000000' });
  assert.deepEqual(applied.rules.map(r => [r.columnIndex, r.method]), [[COLUMNS.Name, 'hash'], [COLUMNS.Age, 'categorize']]);
  assert.equal(applied.rules[0].options.hashType, 'md5');
  assert.equal(applied.rules[1].options.categoriesText, '18-30: Young\nBucket');
  const output = anonymize(rt, applied.rules.map(r => ({ ...r, enabled: true }))).rows;
  assert.deepEqual(column(output, 'Age'), ['Other', 'Young', 'Other', 'Other']);
  assert.match(column(output, 'Name')[0], /^[0-9a-f]{32}$/, 'the old MD5 rule keeps MD5 (salted)');
  assert.equal(rt.callFromClient('deleteTemplate', '1700000000000').success, true);
  assert.deepEqual(JSON.parse(rt.state.properties.document.get('ANONFLOW_TEMPLATES')), []);
});
