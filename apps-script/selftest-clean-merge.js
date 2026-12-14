// Runs cleanAndMergeExistingData() from Code.gs against a fake spreadsheet. Run: node apps-script/selftest-clean-merge.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8');

const HEAD = ['LAST NAME', 'FIRST NAME', 'MIDDLE NAME', 'LRN NUMBER', 'AGE', 'SEX', 'FB NAME', 'EMAIL ADDRESS', "STUDENT'S CONTACT NUMBER", 'NAME OF GUARDIAN', "GUARDIAN'S CONTACT NUMBER", 'NAME OF SCHOOL', 'GRADE / SECTION', 'NAME OF ADVISER'];
const row = (o) => [o.last || '', o.first || '', '', o.lrn ?? '', '16', 'M', '', o.email || '', o.phone ?? '', '', o.gphone ?? '', o.school || '', o.section || '', o.adviser || ''];

function chainable(obj) {
  return new Proxy(obj, { get: (t, p) => (p in t ? t[p] : () => chainable(t)) });
}

let log = [];
class Sheet {
  constructor(name, rows = []) {
    this.name = name;
    this.data = rows.map((r) => r.slice());
    this.bg = {};
    this.notes = {};
    this.tabColor = null;
    return chainable(this); // formatting calls (setRowHeight, setFrozenRows...) are no-ops
  }
  getName() { return this.name; }
  getLastRow() {
    for (let i = this.data.length; i > 0; i--) if (this.data[i - 1].some((v) => String(v).trim() !== '')) return i;
    return 0;
  }
  getMaxRows() { return 1000; }
  deleteRow(r) { log.push('write'); this.data.splice(r - 1, 1); }
  deleteRows(r, n) { this.data.splice(r - 1, n); }
  insertRowsBefore(r, n) { this.data.splice(r - 1, 0, ...Array.from({ length: n }, () => [])); }
  setTabColor(c) { this.tabColor = c; }
  getRange(r, c, nr = 1, nc = 1) {
    if (typeof r === 'string') return chainable({});
    const sh = this;
    const cell = (i, j) => (sh.data[r - 1 + i] || [])[c - 1 + j];
    return chainable({
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cell(i, j) ?? '')),
      getDisplayValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => String(cell(i, j) ?? ''))),
      setValues: (vals) => {
        log.push('write');
        vals.forEach((rv, i) => {
          while (sh.data.length < r + i) sh.data.push(Array(14).fill(''));
          rv.forEach((v, j) => (sh.data[r - 1 + i][c - 1 + j] = v));
        });
        return chainable({});
      },
      clearContent: () => {
        for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (sh.data[r - 1 + i]) sh.data[r - 1 + i][c - 1 + j] = '';
      },
      getBackgrounds: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => sh.bg[`${r + i},${c + j}`] || '#ffffff')),
      setBackgrounds: (vals) => vals.forEach((rv, i) => rv.forEach((v, j) => (sh.bg[`${r + i},${c + j}`] = v))),
      setNote: (n) => (sh.notes[`${r},${c}`] = n),
    });
  }
}

function makeSpreadsheet() {
  const sheets = [
    new Sheet('_ENCODERS', [['ENCODER_ID', 'PIN']]),
    new Sheet('BAGONG SILANGAN HIGH SCHOOL', [HEAD,
      row({ last: 'DELA CRUZ', first: 'JUAN', lrn: '136111111111', email: 'road 6, up na compound', phone: '09171234567', gphone: 9171234567, school: 'BSHS', section: '10-LUNA', adviser: 'MAAM FAUSTO' }),
    ]),
    new Sheet('BSHS 10', [HEAD,
      row({ last: 'DELA CRUZ', first: 'JUAN', lrn: '136111111111', school: 'BSHS 10' }), // duplicate by LRN: stays here
      row({ last: 'SANCHEZ', first: 'LYNDON', lrn: '908889123456', email: 'Lyndon @gmail.com', phone: '0917123', section: '10- DE JESUS', adviser: "MA'AM REYES" }),
      row({ last: 'AJERO', first: 'PAUL KENJI' }),
    ]),
    new Sheet('BAGONG SILANGAN HS GLGTHS', [HEAD, row({ last: 'LAVENTE', first: 'JOSEPH NOEL', lrn: '412345678901', email: "i'm" })]),
    new Sheet('GR. 10', [HEAD, row({ last: 'MONDEJAR', first: 'YSA DENISE', email: 'mondejar, ysa denise' })]),
    new Sheet('GR. 11', [HEAD]),
    new Sheet('BATASAN HS', [HEAD, row({ last: 'MANEJA', first: 'CURTH JAMES', lrn: 136222222222, adviser: 'SIRAJ ALI' })]),
  ];
  const ss = {
    sheets,
    getSheets: () => sheets.slice(),
    getSheetByName: (n) => sheets.find((s) => s.name === n) || null,
    insertSheet: (n) => { const s = new Sheet(n); sheets.push(s); return s; },
    deleteSheet: (s) => { log.push('write'); sheets.splice(sheets.indexOf(s), 1); },
    getSpreadsheetTimeZone: () => 'Asia/Manila',
    setRecalculationInterval: (v) => (ss.recalc = v),
  };
  return ss;
}

function load(ss, answer) {
  const alerts = [];
  const ui = {
    ButtonSet: { YES_NO: 'YES_NO', OK: 'OK' },
    Button: { YES: 'YES', NO: 'NO' },
    alert: (...a) => { alerts.push(a); return answer; },
  };
  const env = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, getUi: () => ui, flush: () => {}, ProtectionType: {} },
    LockService: { getScriptLock: () => ({ waitLock: () => log.push('lock'), releaseLock: () => log.push('unlock') }) },
  };
  const fn = new Function('SpreadsheetApp', 'LockService', '__log',
    src + '\nbackupEnrollmentSheet = function () { __log.push("backup"); };' +
    '\nformatAllSchoolTabs = function () { __log.push("format"); };\nrefreshDashboard = function () {};' +
    '\nreturn cleanAndMergeExistingData;');
  return { run: fn(env.SpreadsheetApp, env.LockService, log), alerts };
}

// 1) Answer NO: nothing happens, not even a backup
let ss = makeSpreadsheet();
log = [];
const before = JSON.stringify(ss.sheets.map((s) => s.data));
load(ss, 'NO').run();
assert.deepStrictEqual(log, []);
assert.strictEqual(JSON.stringify(ss.sheets.map((s) => s.data)), before);

// 2) Answer YES
ss = makeSpreadsheet();
log = [];
const t = load(ss, 'YES');
t.run();
assert.strictEqual(log[0], 'backup', 'backup happens before any change');
assert.strictEqual(log[1], 'lock');
assert.ok(log.includes('format'));

const names = ss.sheets.map((s) => s.name);
assert.ok(!names.includes('BAGONG SILANGAN HS GLGTHS'), 'emptied alias tab removed');
assert.ok(!names.includes('GR. 11'), 'empty grade tab removed');
assert.ok(names.includes('GR. 10') && ss.getSheetByName('GR. 10').tabColor, 'grade tab with data kept and colored');
assert.strictEqual(ss.getSheetByName('GR. 10').data[1][0], 'MONDEJAR', 'grade tab rows untouched');

const bshs10 = ss.getSheetByName('BSHS 10');
assert.ok(bshs10, 'tab with a duplicate is kept');
assert.strictEqual(bshs10.getLastRow(), 2, 'only the duplicate row is left');
assert.strictEqual(bshs10.data[1][0], 'DELA CRUZ');

const main = ss.getSheetByName('BAGONG SILANGAN HIGH SCHOOL');
const byLast = (sh, last) => sh.data.find((r) => r[0] === last);
const juan = byLast(main, 'DELA CRUZ');
assert.strictEqual(juan[7], '', 'junk email cleared');
assert.match(main.notes['2,8'], /road 6, up na compound/, 'old email kept as a note');
assert.strictEqual(juan[11], 'BAGONG SILANGAN HIGH SCHOOL', 'school column normalized');
assert.strictEqual(juan[12], '10 - LUNA');
assert.strictEqual(juan[13], 'FAUSTO');
assert.strictEqual(juan[10], 9171234567, 'phone value never changed');
assert.strictEqual(main.bg['2,11'], '#fef3c7', '10-digit guardian phone highlighted');
assert.notStrictEqual(main.bg['2,4'], '#fef3c7', 'good LRN not highlighted');

const lyndon = byLast(main, 'SANCHEZ');
const lr = main.data.indexOf(lyndon) + 1;
assert.strictEqual(lyndon[3], '908889123456', 'LRN never changed');
assert.strictEqual(lyndon[7], 'lyndon@gmail.com'.replace('lyndon', 'Lyndon'), 'stray space removed, case kept');
assert.strictEqual(lyndon[11], 'BAGONG SILANGAN HIGH SCHOOL');
assert.strictEqual(lyndon[12], '10 - DE JESUS');
assert.strictEqual(lyndon[13], 'REYES');
assert.strictEqual(main.bg[`${lr},4`], '#fef3c7', 'LRN starting with 9 highlighted');
assert.strictEqual(main.bg[`${lr},9`], '#fef3c7', 'short phone highlighted');
assert.ok(byLast(main, 'AJERO') && byLast(main, 'LAVENTE'), 'all non-duplicate rows moved');
assert.strictEqual(byLast(main, 'LAVENTE')[7], '', "\"i'm\" cleared");

const bat = ss.getSheetByName('BATASAN HIGH SCHOOL');
assert.ok(bat && !names.includes('BATASAN HS'), 'Batasan tab created and alias removed');
assert.strictEqual(bat.data[1][3], '136222222222', 'numeric LRN moved as exact text');
assert.strictEqual(bat.data[1][13], 'SIRAJ ALI', 'name that only looks like a title is kept');

const studentCount = (s) => s.sheets.filter((x) => !x.name.startsWith('_')).reduce((n, x) => n + x.data.slice(1).filter((r) => r.some((v) => String(v).trim())).length, 0);
assert.strictEqual(studentCount(ss), 7, 'no student row lost (6 students + 1 duplicate left for review)');
assert.match(t.alerts[1][1], /4 row\(s\) moved|5 row\(s\) moved/);

// 3) Running it again changes nothing more
const snapshot = JSON.stringify(ss.sheets.map((s) => [s.name, s.data, s.bg]));
load(ss, 'YES').run();
assert.strictEqual(JSON.stringify(ss.sheets.map((s) => [s.name, s.data, s.bg])), snapshot, 'second run is a no-op');

// 4) _HISTORY: latest syncs at the top, SHEET STATUS spots students deleted from their tab
function loadSync(book) {
  const alerts = [];
  const SpreadsheetApp = {
    getActiveSpreadsheet: () => book,
    getUi: () => ({ alert: (m) => alerts.push(m) }),
    flush: () => {},
    RecalculationInterval: { ON_CHANGE: 'ON_CHANGE', MINUTE: 'MINUTE', HOUR: 'HOUR' },
  };
  const LockService = { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) };
  const ContentService = { createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }), MimeType: {} };
  const consoleStub = { warn: (m) => { throw new Error('history update failed: ' + m); } };
  const fn = new Function('SpreadsheetApp', 'LockService', 'ContentService', 'console',
    src + '\nreturn { handleSync_, refreshSyncHistory, HISTORY_LIMIT };');
  return { api: fn(SpreadsheetApp, LockService, ContentService, consoleStub), alerts };
}
const HIST_HEAD = ['TIME AGO', 'SYNCED AT', 'SCHOOL TAB', 'STUDENT NAME', 'LRN', 'ENCODER', 'SYNC RESULT', 'SHEET STATUS'];
const book = makeSpreadsheet();
const loaded = loadSync(book);
const sync = loaded.api;
const jwt = { method: 'JWT', encoderId: 'ENCODER-02' };
const r1 = sync.handleSync_({ records: [
  { id: 'a1', lastName: 'Ajero', firstName: 'Paul', lrn: '136000000001', schoolName: 'BHS' },
  { id: 'a2', lastName: 'Cruz', firstName: 'Ana', lrn: '', schoolName: 'BHS' },
] }, jwt);
assert.deepStrictEqual(r1.syncedIds, ['a1', 'a2']);
const r2 = sync.handleSync_({ records: [
  { id: 'b1', lastName: 'Bago', firstName: 'Kid', lrn: '136000000002', schoolName: 'BSHS' },
  { id: 'b2', lastName: 'Ajero', firstName: 'Paul', lrn: '136000000001', schoolName: 'BATASAN HIGH SCHOOL' },
] }, jwt);
assert.deepStrictEqual(r2.duplicateIds, ['b2']);
const hist = book.getSheetByName('_HISTORY');
assert.ok(hist, '_HISTORY created');
assert.strictEqual(book.recalc, 'MINUTE', 'NOW() refreshes every minute');
assert.deepStrictEqual(hist.data[0].slice(0, 8), HIST_HEAD);
assert.strictEqual(hist.getLastRow(), 5, 'four history rows');
const histRows = () => hist.data.slice(1, hist.getLastRow());
assert.ok(histRows().every((r) => r[1] instanceof Date), 'SYNCED AT is a real time for the formula');
const times = histRows().map((r) => r[1].getTime());
assert.deepStrictEqual(times, [...times].sort((a, b) => b - a), 'newest on top');
const byName = (n, res) => histRows().find((r) => r[3] === n && r[6] === res);
assert.strictEqual(byName('AJERO, PAUL', 'SYNCED')[7], 'IN SHEET');
assert.strictEqual(byName('CRUZ, ANA', 'SYNCED')[7], 'IN SHEET', 'blank LRN matched by LAST|FIRST');
assert.strictEqual(byName('AJERO, PAUL', 'DUPLICATE_LRN')[7], '', 'no sheet status for duplicates');
assert.strictEqual(byName('AJERO, PAUL', 'SYNCED')[4], '136000000001');

// Someone deletes two synced students from the school tab, then Refresh Sync History
const batTab = book.getSheetByName('BATASAN HIGH SCHOOL');
batTab.data = batTab.data.filter((r) => r[0] !== 'AJERO' && r[0] !== 'CRUZ');
sync.refreshSyncHistory();
const hrow = (n) => hist.data.indexOf(byName(n, 'SYNCED')) + 1;
assert.strictEqual(byName('AJERO, PAUL', 'SYNCED')[7], 'DELETED FROM SHEET');
assert.strictEqual(byName('CRUZ, ANA', 'SYNCED')[7], 'DELETED FROM SHEET');
assert.strictEqual(byName('BAGO, KID', 'SYNCED')[7], 'IN SHEET');
assert.strictEqual(hist.bg[`${hrow('AJERO, PAUL')},8`], '#fee2e2', 'deleted row is light red');
assert.strictEqual(hist.bg[`${hrow('BAGO, KID')},8`], null, 'present row not red');
assert.match(String(loaded.alerts.at(-1)), /2 synced student\(s\) are no longer/);
assert.strictEqual(hist.getLastRow(), 5, 'rebuild does not duplicate');
assert.ok(batTab.data.every((r) => r.length <= 14), 'school tab stays A-N');

// Cap: only the latest HISTORY_LIMIT entries are listed
const many = Array.from({ length: 130 }, (_, i) => ({ id: 'm' + i, lastName: 'Many' + i, firstName: 'X', lrn: String(136100000000 + i), schoolName: 'CULIAT HIGH SCHOOL' }));
sync.handleSync_({ records: many }, jwt);
assert.strictEqual(hist.getLastRow() - 1, sync.HISTORY_LIMIT, 'history capped at the latest 100');
assert.ok(histRows().every((r) => r[3] !== 'BAGO, KID'), 'older entries drop off');

console.log('CLEAN_MERGE_SELFTEST_OK');
