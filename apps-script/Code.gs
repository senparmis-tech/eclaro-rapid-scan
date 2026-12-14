/**
 * Eclaro Academy — Reservation Form AI Extraction & Google Sheets Sync Backend (v1.3)
 *
 * Bound to: SENIOR HIGH SCHOOL ENROLLMENT FORM (Google Sheets)
 *
 * Script Properties (Project Settings -> Script Properties):
 *   - API_SECRET                : Shared fallback secret (and fallback JWT signing key if JWT_SECRET unset)
 *   - JWT_SECRET                : Recommended 32+ char secret for HS256 JWT signing
 *   - GEMINI_API_KEY            : Optional server fallback key (leave blank or set REQUIRE_DEVICE_GEMINI_KEY=true so every device MUST use its own key)
 *   - REQUIRE_DEVICE_GEMINI_KEY : Set "true" to enforce that every device supplies its own Gemini API key (protects admin key)
 *   - GEMINI_MODEL              : Optional primary model (default: "gemini-2.5-flash")
 *   - GEMINI_PRO_MODEL          : Optional escalation model for messy handwriting (default: "gemini-2.5-pro")
 *   - AUTO_PRO_ESCALATION       : Optional, set "false" to disable automatic Flash -> Pro retry
 *   - STRICT_JWT_ONLY           : Optional, set "true" to disable legacy API_SECRET fallback
 */

const HEADERS = [
  'LAST NAME',
  'FIRST NAME',
  'MIDDLE NAME',
  'LRN NUMBER',
  'AGE',
  'SEX',
  'FB NAME',
  'EMAIL ADDRESS',
  "STUDENT'S CONTACT NUMBER",
  'NAME OF GUARDIAN',
  "GUARDIAN'S CONTACT NUMBER",
  'NAME OF SCHOOL',
  'GRADE / SECTION',
  'NAME OF ADVISER',
];

const COLUMN_WIDTHS = [
  170, // A: LAST NAME
  190, // B: FIRST NAME
  150, // C: MIDDLE NAME
  160, // D: LRN NUMBER
  70,  // E: AGE
  70,  // F: SEX
  220, // G: FB NAME
  250, // H: EMAIL ADDRESS
  290, // I: STUDENT'S CONTACT NUMBER (wide enough for the 14pt bold header)
  240, // J: NAME OF GUARDIAN
  300, // K: GUARDIAN'S CONTACT NUMBER (wide enough for the 14pt bold header)
  250, // L: NAME OF SCHOOL
  170, // M: GRADE / SECTION
  220, // N: NAME OF ADVISER
];

const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest';
const DEFAULT_GEMINI_PRO_MODEL = 'gemini-pro-latest';
const JWT_EXPIRY_SECONDS = 7 * 24 * 60 * 60; // 7-day shift token

const AUDIT_SHEET_NAME = '_SYNC_AUDIT_LOG';
const ENCODERS_SHEET_NAME = '_ENCODERS';
const DASHBOARD_SHEET_NAME = '_DASHBOARD';
const HISTORY_SHEET_NAME = '_HISTORY';
const HISTORY_HEADERS = ['TIME AGO', 'SYNCED AT', 'SCHOOL TAB', 'STUDENT NAME', 'LRN', 'ENCODER', 'SYNC RESULT', 'SHEET STATUS'];
const HISTORY_LIMIT = 100; // keeps the NOW() formulas light
const DELETED_RED = '#fee2e2';
// Live "Just now / 3 mins ago / 2 hrs ago" from SYNCED AT in the same row (column B).
const TIME_AGO_FORMULA =
  '=IF(RC[1]="","",IF((NOW()-RC[1])*1440<1,"Just now",IF((NOW()-RC[1])*1440<60,INT((NOW()-RC[1])*1440)&" mins ago",' +
  'IF((NOW()-RC[1])*24<24,INT((NOW()-RC[1])*24)&" hrs ago",INT(NOW()-RC[1])&" days ago"))))';
const BACKUP_FOLDER_NAME = 'Eclaro Enrollment Backups';
const BACKUP_RETENTION_DAYS = 30;

/**
 * Normalizes shorthand / common school name variations into official tab names
 * so typos never split one school across two tabs.
 */
const SCHOOL_ALIASES = {
  'BAGONG SILANGAN HS': 'BAGONG SILANGAN HIGH SCHOOL',
  'BAGONG SILANGAN NATIONAL HIGH SCHOOL': 'BAGONG SILANGAN HIGH SCHOOL',
  'BSHS': 'BAGONG SILANGAN HIGH SCHOOL',
  'BATASAN HS': 'BATASAN HIGH SCHOOL',
  'BATASAN HILLS NATIONAL HIGH SCHOOL': 'BATASAN HIGH SCHOOL',
  'BHNHS': 'BATASAN HIGH SCHOOL',
  'CULIAT HS': 'CULIAT HIGH SCHOOL',
  'CULIAT NATIONAL HIGH SCHOOL': 'CULIAT HIGH SCHOOL',
  'CHS': 'CULIAT HIGH SCHOOL',
};

/**
 * Adds a 1-click "Eclaro Tools" menu inside Google Sheets.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Eclaro Tools')
    .addItem('Refresh Live Dashboard (_DASHBOARD)', 'refreshDashboard')
    .addItem('Refresh Sync History (_HISTORY)', 'refreshSyncHistory')
    .addItem('Setup / Open Staff Logins (_ENCODERS)', 'setupEncodersSheet')
    .addSeparator()
    .addItem('Format All School Tabs', 'formatAllSchoolTabs')
    .addItem('Remove Duplicates (All School Tabs)', 'removeDuplicatesAllTabs')
    .addItem('Clean & Merge Existing Data', 'cleanAndMergeExistingData')
    .addItem('Protect Row 1 Headers (All Tabs)', 'protectAllHeaders')
    .addSeparator()
    .addItem('Backup Sheet Now (Google Drive)', 'backupEnrollmentSheet')
    .addItem('Enable Nightly 11 PM Auto-Backup', 'enableDailyBackupTrigger')
    .addToUi();
}

/**
 * Creates (or opens) the _ENCODERS tab for managing staff JWT logins & instant revocation.
 */
function setupEncodersSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = getOrCreateEncodersSheet_(ss);
  sheet.showSheet();
  ss.setActiveSheet(sheet);
  SpreadsheetApp.getUi().alert(
    'Staff Logins (_ENCODERS) is ready! Add rows with ENCODER_ID, PIN, ROLE, and ACTIVE (TRUE/FALSE). Set ACTIVE to FALSE anytime to immediately revoke a phone.'
  );
}

/**
 * Builds/refreshes the _DASHBOARD summary tab with live per-school and per-encoder counts.
 */
function refreshDashboard() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let dash = ss.getSheetByName(DASHBOARD_SHEET_NAME);
  if (!dash) {
    dash = ss.insertSheet(DASHBOARD_SHEET_NAME, 0);
  } else {
    dash.clear();
  }

  const schoolSheets = ss.getSheets().filter(function (s) {
    return !isInternalTab_(s.getName());
  });

  const summaryRows = [];
  let grandTotal = 0;
  let grandMissingLrn = 0;
  let grandMale = 0;
  let grandFemale = 0;

  schoolSheets.forEach(function (sheet) {
    const lastRow = sheet.getLastRow();
    let count = 0;
    let missingLrn = 0;
    let male = 0;
    let female = 0;

    if (lastRow >= 2) {
      const vals = sheet.getRange(2, 1, lastRow - 1, 6).getDisplayValues();
      for (let i = 0; i < vals.length; i++) {
        const last = cleanUpper_(vals[i][0]);
        const first = cleanUpper_(vals[i][1]);
        if (!last && !first) continue;
        count++;
        const lrn = cleanDigits_(vals[i][3]);
        if (lrn.length !== 12) missingLrn++;
        const sex = cleanSex_(vals[i][5]);
        if (sex === 'M') male++;
        else if (sex === 'F') female++;
      }
    }

    grandTotal += count;
    grandMissingLrn += missingLrn;
    grandMale += male;
    grandFemale += female;
    summaryRows.push([sheet.getName(), count, missingLrn, male, female]);
  });

  const tz = ss.getSpreadsheetTimeZone() || 'Asia/Manila';
  const updatedAt = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd hh:mm a');

  dash.getRange('A1:E1').setValues([['ECLARO ACADEMY — SHS ENROLLMENT DASHBOARD', '', '', '', '']]);
  dash.getRange('A1:E1').merge().setFontFamily('Calibri').setFontSize(16).setFontWeight('bold');
  dash.getRange('A2').setValue('Last Refreshed: ' + updatedAt).setFontFamily('Calibri').setFontSize(10);

  dash.getRange('A4:E4').setValues([['SCHOOL TAB', 'TOTAL STUDENTS', 'MISSING/INVALID LRN', 'MALE', 'FEMALE']]);
  dash.getRange('A4:E4').setFontFamily('Calibri').setFontSize(12).setFontWeight('bold').setBackground('#e2e8f0');

  if (summaryRows.length > 0) {
    dash.getRange(5, 1, summaryRows.length, 5).setValues(summaryRows).setFontFamily('Calibri').setFontSize(11);
  }

  const totalRow = 5 + summaryRows.length;
  dash.getRange(totalRow, 1, 1, 5).setValues([['GRAND TOTAL', grandTotal, grandMissingLrn, grandMale, grandFemale]]);
  dash.getRange(totalRow, 1, 1, 5).setFontFamily('Calibri').setFontSize(12).setFontWeight('bold').setBackground('#dbeafe');

  // Per-Encoder Activity from _SYNC_AUDIT_LOG
  const auditSheet = ss.getSheetByName(AUDIT_SHEET_NAME);
  const encoderStartRow = totalRow + 3;
  dash.getRange(encoderStartRow, 1, 1, 3).setValues([['ENCODER', 'SYNCED ROWS', 'DUPLICATES CAUGHT']]);
  dash.getRange(encoderStartRow, 1, 1, 3).setFontFamily('Calibri').setFontSize(12).setFontWeight('bold').setBackground('#e2e8f0');

  if (auditSheet && auditSheet.getLastRow() >= 2) {
    const auditVals = auditSheet.getRange(2, 2, auditSheet.getLastRow() - 1, 6).getDisplayValues();
    const byEncoder = {};
    for (let i = 0; i < auditVals.length; i++) {
      const enc = cleanUpper_(auditVals[i][0] || 'UNKNOWN');
      const st = cleanUpper_(auditVals[i][5]);
      if (!byEncoder[enc]) byEncoder[enc] = { synced: 0, dup: 0 };
      if (st === 'SYNCED') byEncoder[enc].synced++;
      else if (st.indexOf('DUPLICATE') === 0) byEncoder[enc].dup++;
    }
    const encRows = Object.keys(byEncoder).map(function (enc) {
      return [enc, byEncoder[enc].synced, byEncoder[enc].dup];
    });
    if (encRows.length > 0) {
      dash.getRange(encoderStartRow + 1, 1, encRows.length, 3).setValues(encRows).setFontFamily('Calibri').setFontSize(11);
    }
  }

  dash.setColumnWidth(1, 280);
  dash.setColumnWidth(2, 140);
  dash.setColumnWidth(3, 180);
  dash.setColumnWidth(4, 100);
  dash.setColumnWidth(5, 100);
  dash.setFrozenRows(4);
  SpreadsheetApp.flush();
}

/** Menu: rebuilds _HISTORY (latest 100 syncs) and re-checks which students are still in their tab. */
function refreshSyncHistory() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let result;
  try {
    result = rebuildHistory_(ss);
  } finally {
    lock.releaseLock();
  }
  SpreadsheetApp.getUi().alert(
    '_HISTORY shows the latest ' + result.rows + ' sync entr' + (result.rows === 1 ? 'y' : 'ies') + ' (newest at the top).\n' +
      (result.deleted
        ? result.deleted + ' synced student(s) are no longer in their school tab: see the red DELETED FROM SHEET rows.'
        : 'Every synced student in the list is still in its school tab.')
  );
}

/**
 * Rewrites _HISTORY from the last HISTORY_LIMIT rows of _SYNC_AUDIT_LOG, newest at row 2.
 * SHEET STATUS is checked against the school tabs right now (12-digit LRN, else LAST|FIRST).
 */
function rebuildHistory_(ss) {
  const sheet = getOrCreateHistorySheet_(ss);
  const audit = ss.getSheetByName(AUDIT_SHEET_NAME);
  let auditRows = [];
  if (audit && audit.getLastRow() >= 2) {
    const first = Math.max(2, audit.getLastRow() - HISTORY_LIMIT + 1);
    auditRows = audit.getRange(first, 1, audit.getLastRow() - first + 1, 7).getValues();
  }

  const keysByTab = {};
  const keysFor = function (tab) {
    if (!(tab in keysByTab)) {
      const tabSheet = ss.getSheetByName(tab);
      keysByTab[tab] = tabSheet ? getExistingKeys_(tabSheet) : null;
    }
    return keysByTab[tab];
  };

  let deleted = 0;
  const rows = auditRows
    .filter(function (r) {
      return String(r[0]).trim() !== '';
    })
    .map(function (r) {
      const when = r[0] instanceof Date ? r[0] : new Date(String(r[0]));
      const tab = cleanUpper_(r[3]);
      const fullName = cleanUpper_(r[5]);
      const lrn = cleanDigits_(cellText_(r[4]));
      const result = cleanUpper_(r[6]);
      let status = '';
      if (result === 'SYNCED') {
        const keys = keysFor(tab);
        const comma = fullName.indexOf(', ');
        const nameKey = comma > 0 ? fullName.slice(0, comma) + '|' + fullName.slice(comma + 2) : '';
        const present = keys && (lrn.length === 12 ? keys.lrns[lrn] : Boolean(nameKey && keys.names[nameKey]));
        status = present ? 'IN SHEET' : 'DELETED FROM SHEET';
        if (!present) deleted++;
      }
      return [isNaN(when.getTime()) ? String(r[0]) : when, tab, fullName, cellText_(r[4]), cleanUpper_(r[1]), result, status];
    })
    .sort(function (a, b) {
      return (b[0] instanceof Date ? b[0].getTime() : 0) - (a[0] instanceof Date ? a[0].getTime() : 0);
    });

  const width = HISTORY_HEADERS.length;
  const oldLast = sheet.getLastRow();
  if (oldLast >= 2) {
    const old = sheet.getRange(2, 1, oldLast - 1, width);
    old.clearContent();
    old.setBackground(null);
  }
  const n = rows.length;
  if (n > 0) {
    sheet.getRange(2, 5, n, 1).setNumberFormat('@');
    sheet.getRange(2, 2, n, 1).setNumberFormat('yyyy-mm-dd hh:mm am/pm');
    sheet.getRange(2, 2, n, width - 1).setValues(rows);
    sheet.getRange(2, 1, n, 1).setFormulaR1C1(TIME_AGO_FORMULA);
    sheet.getRange(2, width, n, 1).setBackgrounds(
      rows.map(function (r) {
        return [r[width - 2] === 'DELETED FROM SHEET' ? DELETED_RED : null];
      })
    );
  }
  return { rows: n, deleted: deleted };
}

function getOrCreateHistorySheet_(ss) {
  let sheet = ss.getSheetByName(HISTORY_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(HISTORY_SHEET_NAME);
    sheet.setFrozenRows(1);
    // TIME AGO uses NOW(); recalculate every minute so it stays current.
    ss.setRecalculationInterval(SpreadsheetApp.RecalculationInterval.MINUTE);
  }
  const width = HISTORY_HEADERS.length;
  const header = sheet.getRange(1, 1, 1, width);
  if (header.getValues()[0].join('|') !== HISTORY_HEADERS.join('|')) {
    // New tab, or the 7-column version from before SHEET STATUS existed.
    header.setValues([HISTORY_HEADERS]).setFontFamily('Calibri').setFontWeight('bold').setBackground('#e2e8f0');
    [110, 170, 260, 260, 140, 130, 140, 170].forEach(function (w, i) {
      sheet.setColumnWidth(i + 1, w);
    });
    const oldFilter = sheet.getFilter();
    if (oldFilter) oldFilter.remove();
    sheet.getRange(1, 1, sheet.getMaxRows(), width).createFilter();
  }
  return sheet;
}

/**
 * 1-click formatter: applies Calibri font, 14pt bold headers, 11pt data rows,
 * exact A-N column widths, and plain-text LRN/contact columns to EVERY school tab.
 */
function formatAllSchoolTabs() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();
  sheets.forEach(function (sheet) {
    if (isInternalTab_(sheet.getName())) return;
    formatSchoolSheet_(sheet);
  });
  SpreadsheetApp.flush();
}

/**
 * 1-click deduplicator: scans all school tabs and removes duplicate rows
 * (matching 12-digit LRN, or LAST+FIRST name when LRN is blank), keeping the first entry.
 * Ideal right after merging pre-existing Excel sheets from other encoders.
 */
function removeDuplicatesAllTabs() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let totalRemoved = 0;

  ss.getSheets().forEach(function (sheet) {
    if (isInternalTab_(sheet.getName())) return;
    const lastRow = sheet.getLastRow();
    if (lastRow < 3) return;

    const vals = sheet.getRange(2, 1, lastRow - 1, 4).getDisplayValues();
    const seenLrns = {};
    const seenNames = {};
    const rowsToDelete = [];

    for (let i = 0; i < vals.length; i++) {
      const last = cleanUpper_(vals[i][0]);
      const first = cleanUpper_(vals[i][1]);
      const lrn = cleanDigits_(vals[i][3]);
      if (!last && !first && !lrn) continue;

      const nameKey = last && first ? last + '|' + first : '';
      let isDup = false;

      if (lrn.length === 12) {
        if (seenLrns[lrn]) isDup = true;
        else seenLrns[lrn] = true;
      } else if (nameKey) {
        if (seenNames[nameKey]) isDup = true;
        else seenNames[nameKey] = true;
      }

      if (isDup) {
        rowsToDelete.push(i + 2);
      } else if (nameKey) {
        seenNames[nameKey] = true;
      }
    }

    // Delete from bottom to top so row indices stay accurate
    for (let d = rowsToDelete.length - 1; d >= 0; d--) {
      sheet.deleteRow(rowsToDelete[d]);
      totalRemoved++;
    }
  });

  SpreadsheetApp.flush();
  SpreadsheetApp.getUi().alert(
    totalRemoved === 0
      ? 'No duplicates found across any school tab!'
      : 'Removed ' + totalRemoved + ' duplicate row(s) across all school tabs.'
  );
}

const REVIEW_YELLOW = '#fef3c7';
const ADVISER_TITLE_RE = /^(?:(?:MA['’]?AM|MAM|SIR|MRS|MR|MS)\s+|(?:MRS|MR|MS)\.\s*)/i;

/**
 * 1-click cleanup of rows saved before the app's data-quality rules.
 * Safe by design: asks first, saves a Drive backup first, never changes names or LRNs,
 * copies rows to the real school tab BEFORE removing them from an alias tab,
 * leaves duplicates and grade-only tabs (e.g. "GR. 10") in place for review,
 * and keeps every cleared email as a cell note.
 */
function cleanAndMergeExistingData() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert(
    'Clean & Merge Existing Data',
    'This will:\n' +
      '• Save a backup copy of this whole spreadsheet to Google Drive first\n' +
      '• Move rows from short/typo school tabs (e.g. "BSHS 10") into the real school tab\n' +
      '• Clear non-email text in EMAIL ADDRESS (the old text is kept as a cell note)\n' +
      '• Tidy GRADE / SECTION dashes and remove MAAM/SIR/MS./MR./MRS. from advisers\n' +
      '• Highlight suspicious LRNs and phone numbers in yellow (never changed)\n\n' +
      'Continue?',
    ui.ButtonSet.YES_NO
  );
  if (answer !== ui.Button.YES) return;

  backupEnrollmentSheet(); // throws on failure, so nothing below runs without a backup

  // Same lock as phone sync, so no phone appends rows while tabs are being merged.
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  const report = { moved: 0, dupLeft: [], deletedTabs: [], reviewTabs: [], emails: 0, sections: 0, advisers: 0, schools: 0, flagged: 0 };
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ss.getSheets().forEach(function (sheet) {
      const name = sheet.getName();
      if (isInternalTab_(name)) return;
      const target = normalizeSchoolName_(name);
      if (target === name) return;
      if (target === 'UNASSIGNED SCHOOL') {
        // Grade-only tab like "GR. 10": we can't know the school, so leave it for a person.
        if (countDataRows_(sheet) === 0) {
          ss.deleteSheet(sheet);
          report.deletedTabs.push(name);
        } else {
          sheet.setTabColor('#f59e0b');
          report.reviewTabs.push(name);
        }
        return;
      }
      mergeAliasTab_(ss, sheet, target, report);
    });

    ss.getSheets().forEach(function (sheet) {
      if (!isInternalTab_(sheet.getName())) cleanTabInPlace_(sheet, report);
    });
  } finally {
    lock.releaseLock();
  }

  formatAllSchoolTabs(); // also keeps D, I and K as Plain Text
  refreshDashboard();

  const lines = [
    'Backup saved to Google Drive -> "' + BACKUP_FOLDER_NAME + '".',
    report.moved + ' row(s) moved into their real school tab.',
    report.deletedTabs.length ? 'Removed empty tab(s): ' + report.deletedTabs.join(', ') : '',
    report.dupLeft.length ? 'Duplicates left for review (already in the real tab): ' + report.dupLeft.join(', ') : '',
    report.reviewTabs.length ? 'Orange tab(s) need a person to pick the school: ' + report.reviewTabs.join(', ') : '',
    report.emails + ' non-email value(s) cleared (old text kept as a cell note).',
    report.sections + ' section(s) and ' + report.advisers + ' adviser name(s) tidied; ' + report.schools + ' school name(s) fixed.',
    report.flagged + ' LRN/phone cell(s) highlighted yellow: please check them against the paper forms.',
  ];
  ui.alert('Clean & Merge Done', lines.filter(Boolean).join('\n'), ui.ButtonSet.OK);
}

function countDataRows_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  return sheet
    .getRange(2, 1, lastRow - 1, HEADERS.length)
    .getValues()
    .filter(function (r) {
      return !isBlankRow_(r);
    }).length;
}

function isBlankRow_(row) {
  return row.every(function (v) {
    return String(v).trim() === '';
  });
}

// Numbers stored as numbers become their exact digits; nothing is padded or guessed.
function cellText_(v) {
  return typeof v === 'number' ? String(Math.round(v)) : String(v == null ? '' : v);
}

function mergeAliasTab_(ss, source, target, report) {
  const lastRow = source.getLastRow();
  const name = source.getName();
  if (lastRow >= 2) {
    const rows = source.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
    const dest = getOrCreateSchoolSheet_(ss, target).sheet;
    const existing = getExistingKeys_(dest);
    const toAppend = [];
    const movedRowNumbers = [];
    let dups = 0;

    rows.forEach(function (r, i) {
      if (isBlankRow_(r)) return;
      const lrn = cleanDigits_(cellText_(r[3]));
      const last = cleanUpper_(r[0]);
      const first = cleanUpper_(r[1]);
      const nameKey = last && first ? last + '|' + first : '';
      // Same duplicate rule as phone sync
      if ((lrn.length === 12 && existing.lrns[lrn]) || (lrn.length !== 12 && nameKey && existing.names[nameKey])) {
        dups++;
        return;
      }
      if (lrn.length === 12) existing.lrns[lrn] = true;
      if (nameKey) existing.names[nameKey] = true;
      const out = r.slice(0, HEADERS.length);
      out[3] = cellText_(r[3]);
      out[8] = cellText_(r[8]);
      out[10] = cellText_(r[10]);
      out[11] = target;
      toAppend.push(out);
      movedRowNumbers.push(i + 2);
    });

    if (toAppend.length) {
      const startRow = Math.max(dest.getLastRow() + 1, 2);
      dest.getRange(startRow, 4, toAppend.length, 1).setNumberFormat('@');
      dest.getRange(startRow, 9, toAppend.length, 1).setNumberFormat('@');
      dest.getRange(startRow, 11, toAppend.length, 1).setNumberFormat('@');
      dest.getRange(startRow, 1, toAppend.length, HEADERS.length).setValues(toAppend);
      SpreadsheetApp.flush(); // rows are safely in the real tab before any are removed here
      for (let d = movedRowNumbers.length - 1; d >= 0; d--) source.deleteRow(movedRowNumbers[d]);
      report.moved += toAppend.length;
    }
    if (dups) report.dupLeft.push(name + ' (' + dups + ')');
  }
  if (countDataRows_(source) === 0) {
    ss.deleteSheet(source);
    report.deletedTabs.push(name);
  }
}

function cleanTabInPlace_(sheet, report) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const n = lastRow - 1;
  const rows = sheet.getRange(2, 1, n, HEADERS.length).getValues();
  const col = function (c) {
    return rows.map(function (r) {
      return [r[c]];
    });
  };
  const emails = col(7);
  const schools = col(11);
  const sections = col(12);
  const advisers = col(13);
  const changed = { h: false, l: false, m: false, n: false };
  const emailRange = sheet.getRange(2, 8, n, 1);

  for (let i = 0; i < n; i++) {
    const rawEmail = String(emails[i][0] || '').trim();
    if (rawEmail) {
      const compact = rawEmail.replace(/\s+/g, '');
      const valid = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(compact);
      const next = valid ? compact : '';
      if (next !== rawEmail) {
        if (!valid) {
          sheet.getRange(i + 2, 8).setNote('Cleared by Clean & Merge (not an email): "' + rawEmail + '"');
          report.emails++;
        }
        emails[i][0] = next;
        changed.h = true;
      }
    }

    const rawSchool = String(schools[i][0] || '').trim();
    const school = rawSchool ? normalizeSchoolName_(rawSchool) : '';
    if (school && school !== rawSchool && school !== 'UNASSIGNED SCHOOL') {
      schools[i][0] = school;
      changed.l = true;
      report.schools++;
    }

    const rawSection = String(sections[i][0] || '');
    const section = rawSection.trim().replace(/\s*-\s*/g, ' - ').replace(/\s+/g, ' ');
    if (section !== rawSection.trim()) {
      sections[i][0] = section;
      changed.m = true;
      report.sections++;
    }

    const rawAdviser = String(advisers[i][0] || '').trim();
    const adviser = rawAdviser.replace(ADVISER_TITLE_RE, '').trim();
    if (adviser !== rawAdviser) {
      advisers[i][0] = adviser;
      changed.n = true;
      report.advisers++;
    }
  }

  // Only columns that actually changed are written back.
  if (changed.h) emailRange.setValues(emails);
  if (changed.l) sheet.getRange(2, 12, n, 1).setValues(schools);
  if (changed.m) sheet.getRange(2, 13, n, 1).setValues(sections);
  if (changed.n) sheet.getRange(2, 14, n, 1).setValues(advisers);

  // Highlight (never edit) LRNs and phones that need a human check against the paper.
  [
    { c: 4, ok: function (d) { return /^[1-4]\d{11}$/.test(d); } },
    { c: 9, ok: function (d) { return /^09\d{9}$/.test(d); } },
    { c: 11, ok: function (d) { return /^09\d{9}$/.test(d); } },
  ].forEach(function (rule) {
    const range = sheet.getRange(2, rule.c, n, 1);
    const bgs = range.getBackgrounds();
    let touched = false;
    for (let i = 0; i < n; i++) {
      const digits = cleanDigits_(cellText_(rows[i][rule.c - 1]));
      const bad = digits !== '' && !rule.ok(digits);
      const current = String(bgs[i][0] || '').toLowerCase();
      if (bad && current !== REVIEW_YELLOW) {
        bgs[i][0] = REVIEW_YELLOW;
        touched = true;
      } else if (!bad && current === REVIEW_YELLOW) {
        bgs[i][0] = null; // fixed since last run: remove only our own yellow
        touched = true;
      }
      if (bad) report.flagged++;
    }
    if (touched) range.setBackgrounds(bgs);
  });
}

/**
 * Adds a warning protection to Row 1 (A1:N1) of every school tab so headers
 * cannot be accidentally edited or sorted.
 */
function protectAllHeaders() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.getSheets().forEach(function (sheet) {
    if (isInternalTab_(sheet.getName())) return;
    const headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
    const existing = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
    const alreadyProtected = existing.some(function (p) {
      return p.getDescription() === 'Eclaro Protected Header Row';
    });
    if (!alreadyProtected) {
      const protection = headerRange.protect();
      protection.setDescription('Eclaro Protected Header Row');
      protection.setWarningOnly(true);
    }
  });
  SpreadsheetApp.getUi().alert('Row 1 headers are now protected with edit warnings on all school tabs.');
}

/**
 * Saves a dated snapshot copy of the entire workbook to Google Drive
 * inside "Eclaro Enrollment Backups" and prunes backups older than 30 days.
 */
function backupEnrollmentSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const file = DriveApp.getFileById(ss.getId());

  const folders = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  const folder = folders.hasNext()
    ? folders.next()
    : DriveApp.createFolder(BACKUP_FOLDER_NAME);

  const tz = ss.getSpreadsheetTimeZone() || 'Asia/Manila';
  const stamp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd_HHmm');
  const backupName = ss.getName() + '_BACKUP_' + stamp;
  file.makeCopy(backupName, folder);

  const cutoffMs = Date.now() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const oldFiles = folder.getFiles();
  while (oldFiles.hasNext()) {
    const f = oldFiles.next();
    if (f.getDateCreated().getTime() < cutoffMs) {
      f.setTrashed(true);
    }
  }
}

/**
 * Installs a daily 11:00 PM Apps Script trigger for backupEnrollmentSheet().
 */
function enableDailyBackupTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  const exists = triggers.some(function (t) {
    return t.getHandlerFunction() === 'backupEnrollmentSheet';
  });
  if (!exists) {
    ScriptApp.newTrigger('backupEnrollmentSheet')
      .timeBased()
      .everyDays(1)
      .atHour(23)
      .create();
  }
  SpreadsheetApp.getUi().alert(
    'Nightly 11:00 PM auto-backup is enabled! Snapshots are saved to Google Drive -> "' +
      BACKUP_FOLDER_NAME +
      '".'
  );
}

function isInternalTab_(name) {
  return String(name || '').startsWith('_');
}

function formatSchoolSheet_(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  }

  const headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
  headerRange
    .setFontFamily('Calibri')
    .setFontSize(14)
    .setFontWeight('bold')
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 30);
  sheet.setFrozenRows(1);

  const maxRows = Math.max(sheet.getMaxRows(), 2);
  if (maxRows >= 2) {
    const dataRange = sheet.getRange(2, 1, maxRows - 1, HEADERS.length);
    dataRange
      .setFontFamily('Calibri')
      .setFontSize(11)
      .setFontWeight('normal')
      .setVerticalAlignment('middle');
    const lastDataRow = sheet.getLastRow();
    if (lastDataRow >= 2) {
      sheet.setRowHeights(2, lastDataRow - 1, 21);
    }
  }

  for (let i = 0; i < COLUMN_WIDTHS.length; i++) {
    sheet.setColumnWidth(i + 1, COLUMN_WIDTHS[i]);
  }

  sheet.getRange('D:D').setNumberFormat('@');
  sheet.getRange('I:I').setNumberFormat('@');
  sheet.getRange('K:K').setNumberFormat('@');
}

function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'Eclaro Academy Reservation Sync',
    version: '1.3.0',
    auth: 'HS256-JWT',
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Missing request body.' });
    }

    const payload = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();

    // Public login endpoint -> returns signed HS256 JWT
    if (payload.action === 'login') {
      return handleLogin_(payload, props);
    }

    // Authenticate every other action via HS256 JWT (or legacy API_SECRET fallback)
    const auth = authenticateRequest_(payload, props);
    if (!auth.ok) {
      return jsonResponse_({ ok: false, error: auth.error, authError: true });
    }

    switch (payload.action) {
      case 'ping':
        return handlePing_(payload, props, auth);
      case 'extract':
        return handleExtract_(payload, props);
      case 'sync':
        return handleSync_(payload, auth);
      default:
        return jsonResponse_({ ok: false, error: 'Unknown action: ' + payload.action });
    }
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

/**
 * Authenticates Encoder ID + PIN against the _ENCODERS tab and returns an HS256 JWT.
 */
function handleLogin_(payload, props) {
  const jwtSecret = getJwtSecret_(props);
  if (!jwtSecret) {
    return jsonResponse_({
      ok: false,
      error: 'Server misconfigured: set JWT_SECRET (or API_SECRET) in Script Properties.',
    });
  }

  const encoderId = cleanUpper_(payload.encoderId);
  const pin = String(payload.pin || '').trim();
  if (!encoderId || !pin) {
    return jsonResponse_({ ok: false, error: 'Encoder ID and PIN are required.' });
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const encSheet = getOrCreateEncodersSheet_(ss);
  const user = findEncoder_(encSheet, encoderId);

  if (!user || !timingSafeEqual_(user.pin, pin)) {
    return jsonResponse_({ ok: false, error: 'Invalid Encoder ID or PIN.' });
  }
  if (!user.active) {
    return jsonResponse_({ ok: false, error: 'This encoder account is disabled.' });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + JWT_EXPIRY_SECONDS;
  const token = signJwt_(
    {
      sub: user.encoderId,
      role: user.role,
      iat: nowSec,
      exp: expSec,
    },
    jwtSecret
  );

  return jsonResponse_({
    ok: true,
    token: token,
    encoderName: user.encoderId,
    role: user.role,
    expiresAt: new Date(expSec * 1000).toISOString(),
  });
}

/**
 * Verifies HS256 JWT (preferred) or legacy API_SECRET (unless STRICT_JWT_ONLY=true).
 */
function authenticateRequest_(payload, props) {
  const token = String(payload.token || '').trim();
  const jwtSecret = getJwtSecret_(props);

  if (token) {
    if (!jwtSecret) {
      return { ok: false, error: 'JWT_SECRET is not configured on the server.' };
    }
    const verified = verifyJwt_(token, jwtSecret);
    if (!verified.ok) {
      return { ok: false, error: verified.error };
    }
    // Check live revocation in _ENCODERS so disabled phones are blocked immediately
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const encSheet = ss.getSheetByName(ENCODERS_SHEET_NAME);
    if (encSheet) {
      const user = findEncoder_(encSheet, verified.payload.sub);
      if (!user || !user.active) {
        return { ok: false, error: 'Encoder account revoked or inactive. Sign in again.' };
      }
    }
    return {
      ok: true,
      method: 'JWT',
      encoderId: cleanUpper_(verified.payload.sub),
      role: verified.payload.role || 'ENCODER',
    };
  }

  const strictJwtOnly = (props.getProperty('STRICT_JWT_ONLY') || '').trim().toLowerCase() === 'true';
  if (strictJwtOnly) {
    return { ok: false, error: 'JWT session required. Please sign in on the Settings tab.' };
  }

  const expectedSecret = (props.getProperty('API_SECRET') || '').trim();
  if (!expectedSecret) {
    return { ok: false, error: 'Unauthorized: sign in with JWT or configure API_SECRET.' };
  }
  if ((payload.secret || '').trim() !== expectedSecret) {
    return { ok: false, error: 'Unauthorized: invalid JWT token or API secret.' };
  }

  return {
    ok: true,
    method: 'LEGACY_SECRET',
    encoderId: cleanUpper_(payload.encoderName || 'LEGACY-PHONE'),
    role: 'ENCODER',
  };
}

/**
 * Health check + returns existing school tabs in the workbook (excluding internal _ tabs).
 */
function handlePing_(payload, props, auth) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss
    .getSheets()
    .map(function (s) {
      return s.getName();
    })
    .filter(function (name) {
      return !isInternalTab_(name);
    });
  const requireDeviceKey =
    (props.getProperty('REQUIRE_DEVICE_GEMINI_KEY') || '').trim().toLowerCase() === 'true';
  const hasDeviceKey = Boolean(String(payload.geminiApiKey || '').trim());
  const hasServerKey = Boolean((props.getProperty('GEMINI_API_KEY') || '').trim());
  const hasGeminiKey = requireDeviceKey ? hasDeviceKey : hasDeviceKey || hasServerKey;

  return jsonResponse_({
    ok: true,
    spreadsheetName: ss.getName(),
    sheets: sheets,
    hasGeminiKey: hasGeminiKey,
    usingDeviceKey: hasDeviceKey,
    requireDeviceKey: requireDeviceKey,
    authMethod: auth.method,
    authenticatedAs: auth.encoderId,
  });
}

/**
 * Calls Gemini Vision API with 4-spot PH handwriting cross-checking
 * and automatic Flash -> Pro escalation for messy/uncertain forms.
 * Supports strict per-device BYOK so each phone uses its own Gemini API key.
 */
function handleExtract_(payload, props) {
  const requireDeviceKey =
    (props.getProperty('REQUIRE_DEVICE_GEMINI_KEY') || '').trim().toLowerCase() === 'true';
  const deviceKey = String(payload.geminiApiKey || '').trim();
  const serverKey = (props.getProperty('GEMINI_API_KEY') || '').trim();

  if (requireDeviceKey && !deviceKey) {
    return jsonResponse_({
      ok: false,
      error:
        'Each device must use its own Gemini API key. Please enter your Gemini API key in Settings.',
    });
  }

  const apiKey = deviceKey || serverKey;
  if (!apiKey) {
    return jsonResponse_({
      ok: false,
      error:
        'No Gemini API key found. Enter your personal Gemini API key in the app Settings tab (aistudio.google.com/apikey).',
    });
  }

  const imageBase64 = payload.imageBase64;
  const mimeType = payload.mimeType || 'image/jpeg';
  if (!imageBase64) {
    return jsonResponse_({ ok: false, error: 'Missing imageBase64.' });
  }

  const primaryModel = (props.getProperty('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL).trim();
  const proModel = (props.getProperty('GEMINI_PRO_MODEL') || DEFAULT_GEMINI_PRO_MODEL).trim();
  const autoEscalate =
    (props.getProperty('AUTO_PRO_ESCALATION') || 'true').trim().toLowerCase() !== 'false';

  let firstAttempt = callGeminiVision_(apiKey, primaryModel, imageBase64, mimeType);
  let modelUsed = primaryModel;

  // Future-proof fallback: if a hardcoded model ID was retired (404), auto-discover the newest active Flash model!
  if (!firstAttempt.ok && firstAttempt.statusCode === 404) {
    const discoveredFlash = discoverActiveModel_(apiKey, 'flash');
    if (discoveredFlash && discoveredFlash !== primaryModel) {
      firstAttempt = callGeminiVision_(apiKey, discoveredFlash, imageBase64, mimeType);
      modelUsed = discoveredFlash;
    }
  }

  if (!firstAttempt.ok) {
    return jsonResponse_({ ok: false, error: firstAttempt.error });
  }

  let extracted = firstAttempt.extracted;
  let escalatedToPro = false;

  // Automatically re-read ONLY messy/uncertain forms with Gemini Pro
  if (autoEscalate && modelUsed !== proModel && shouldEscalateToPro_(extracted)) {
    let proAttempt = callGeminiVision_(apiKey, proModel, imageBase64, mimeType);
    let proUsed = proModel;
    if (!proAttempt.ok && proAttempt.statusCode === 404) {
      const discoveredPro = discoverActiveModel_(apiKey, 'pro');
      if (discoveredPro) {
        proAttempt = callGeminiVision_(apiKey, discoveredPro, imageBase64, mimeType);
        proUsed = discoveredPro;
      }
    }
    if (proAttempt.ok && proAttempt.extracted) {
      extracted = proAttempt.extracted;
      modelUsed = proUsed;
      escalatedToPro = true;
    }
  }

  return jsonResponse_({
    ok: true,
    extracted: extracted,
    modelUsed: modelUsed,
    escalatedToPro: escalatedToPro,
  });
}

function shouldEscalateToPro_(extracted) {
  if (!extracted) return false;
  const flagged = Array.isArray(extracted.flaggedFields) ? extracted.flaggedFields : [];
  const criticalFlagged =
    flagged.indexOf('lrn') !== -1 ||
    flagged.indexOf('lastName') !== -1 ||
    flagged.indexOf('firstName') !== -1;
  const lrnDigits = cleanDigits_(extracted.lrn);
  const suspiciousLrn = lrnDigits.length > 0 && lrnDigits.length !== 12;
  return criticalFlagged || flagged.length >= 2 || suspiciousLrn;
}

function callGeminiVision_(apiKey, model, imageBase64, mimeType) {
  const aiStudioUrl =
    'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model) +
    ':generateContent?key=' +
    encodeURIComponent(apiKey);
  const vertexUrl =
    'https://aiplatform.googleapis.com/v1/publishers/google/models/' +
    encodeURIComponent(model) +
    ':generateContent?key=' +
    encodeURIComponent(apiKey);

  const prompt = [
    'You are reading a photo of a handwritten Eclaro Academy Senior High School Reservation Form (Philippines).',
    'Extract every field accurately into the required JSON schema.',
    'Cross-Checking Rules for Messy Handwriting:',
    '- Cross-check the student name across ALL 4 places on the page: Full Name line, FB Name, Email Address, and Printed Name & Signature at the bottom. Use the clearest spelling to verify messy letters.',
    '- Cross-check student surname against Guardian surname when helpful.',
    '- Return UPPERCASE for all text fields EXCEPT email (return email in lowercase).',
    '- Fix obvious OCR typos in common email domains (e.g., gma1l.com / qmail.com / gmall.com -> gmail.com, yah00.com -> yahoo.com).',
    '- Split Full Name into lastName, firstName, middleName (keep M.I. without period if only initial is written).',
  '- The Full Name is often written FIRST name first (e.g. "LYNDON SANCHEZ"). Decide which word is the family surname by cross-checking FB Name, Email and Guardian Name (the guardian usually shares the surname). Never swap first and last name: "LYNDON SANCHEZ" -> lastName "SANCHEZ", firstName "LYNDON".',
  '- Filipino students often have TWO first names (e.g. "CURTH JAMES MANEJA", "PAUL KENJI L. AJERO", "JOSEPH NOEL PADUA LAVENTE"). Keep both first names in firstName, only the mother\'s maiden name or its initial in middleName, and the family surname in lastName: "JOSEPH NOEL PADUA LAVENTE" -> firstName "JOSEPH NOEL", middleName "PADUA", lastName "LAVENTE".',
  '- email: return "" if the email line holds an address, a name, or any other text that is not an email address (it must contain @ and a domain).',
  '- schoolName: the school name only (e.g. "BAGONG SILANGAN HIGH SCHOOL"); never a grade or section such as "GR. 10".',
    '- lrn: digits only (Philippine DepEd LRN is exactly 12 digits, commonly starting with 136 or 482 in QC). Watch closely for 1 vs 7, 0 vs 6, 5 vs S.',
    '- age: digits only as string (e.g. "16").',
    '- sex: "M" or "F" (or "" if blank).',
    '- studentContact & guardianContact: digits only as string. Philippine mobile numbers have 11 digits starting with 09 (if 10 digits starting with 9, prepend "0").',
    '- consentChecked: true if the RA 10173 consent checkbox is checked/marked, else false.',
    '- If any handwriting is genuinely ambiguous or illegible, add its field key to flaggedFields and explain briefly in flagReasons.',
  ].join('\n');

  const requestBody = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: mimeType,
              data: imageBase64,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          consentChecked: { type: 'BOOLEAN' },
          lastName: { type: 'STRING' },
          firstName: { type: 'STRING' },
          middleName: { type: 'STRING' },
          lrn: { type: 'STRING' },
          age: { type: 'STRING' },
          sex: { type: 'STRING' },
          fbName: { type: 'STRING' },
          email: { type: 'STRING' },
          studentContact: { type: 'STRING' },
          guardianName: { type: 'STRING' },
          guardianContact: { type: 'STRING' },
          schoolName: { type: 'STRING' },
          gradeSection: { type: 'STRING' },
          adviserName: { type: 'STRING' },
          flaggedFields: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
          flagReasons: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
        },
        required: [
          'consentChecked',
          'lastName',
          'firstName',
          'middleName',
          'lrn',
          'age',
          'sex',
          'fbName',
          'email',
          'studentContact',
          'guardianName',
          'guardianContact',
          'schoolName',
          'gradeSection',
          'adviserName',
          'flaggedFields',
          'flagReasons',
        ],
      },
    },
  };

  // Try Google AI Studio endpoint first (works for both AIza... and new AQ.... AI Studio keys).
  // If AI Studio rejects an AQ.... key with 400/403, automatically try Vertex AI Express endpoint.
  const endpoints =
    String(apiKey || '').trim().indexOf('AQ.') === 0
      ? [aiStudioUrl, vertexUrl]
      : [aiStudioUrl];

  let statusCode = 0;
  let rawText = '';
  const maxAttempts = 3;

  for (let eIdx = 0; eIdx < endpoints.length; eIdx++) {
    const endpointUrl = endpoints[eIdx];
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const response = UrlFetchApp.fetch(endpointUrl, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify(requestBody),
        muteHttpExceptions: true,
      });
      statusCode = response.getResponseCode();
      rawText = response.getContentText();

      if (statusCode >= 200 && statusCode < 300) {
        break;
      }

      if ((statusCode === 429 || statusCode === 503) && attempt < maxAttempts) {
        Utilities.sleep(2000 * attempt);
        continue;
      }
      break;
    }

    if (statusCode >= 200 && statusCode < 300) {
      break;
    }
    // Only fall back to second endpoint if the first rejected the key/service (400/401/403)
    if (statusCode !== 400 && statusCode !== 401 && statusCode !== 403) {
      break;
    }
  }

  if (statusCode < 200 || statusCode >= 300) {
    return {
      ok: false,
      statusCode: statusCode,
      error: 'Gemini API error (' + statusCode + '): ' + rawText.slice(0, 300),
    };
  }

  const parsed = JSON.parse(rawText);
  const candidateText =
    parsed &&
    parsed.candidates &&
    parsed.candidates[0] &&
    parsed.candidates[0].content &&
    parsed.candidates[0].content.parts &&
    parsed.candidates[0].content.parts[0] &&
    parsed.candidates[0].content.parts[0].text;

  if (!candidateText) {
    return { ok: false, error: 'Gemini returned an empty response.' };
  }

  return { ok: true, extracted: JSON.parse(candidateText) };
}

/**
 * Dynamically queries Google AI Studio's active models list if a model ID ever returns 404.
 */
function discoverActiveModel_(apiKey, tier) {
  try {
    const listUrl =
      'https://generativelanguage.googleapis.com/v1beta/models?key=' +
      encodeURIComponent(apiKey);
    const resp = UrlFetchApp.fetch(listUrl, { method: 'get', muteHttpExceptions: true });
    if (resp.getResponseCode() < 200 || resp.getResponseCode() >= 300) return '';
    const data = JSON.parse(resp.getContentText());
    const models = Array.isArray(data.models) ? data.models : [];

    const candidates = models
      .filter(function (m) {
        const name = String(m.name || '').toLowerCase();
        const methods = Array.isArray(m.supportedGenerationMethods)
          ? m.supportedGenerationMethods
          : [];
        return (
          methods.indexOf('generateContent') !== -1 &&
          name.indexOf('gemini') !== -1 &&
          name.indexOf('embedding') === -1 &&
          name.indexOf('tts') === -1 &&
          name.indexOf('image') === -1 &&
          name.indexOf(tier) !== -1
        );
      })
      .map(function (m) {
        return String(m.name || '').replace(/^models\//, '');
      });

    if (candidates.length === 0) return '';
    // Prefer newest versioned model (reverse lexical order puts 3.x / latest near top)
    candidates.sort().reverse();
    return candidates[0];
  } catch (e) {
    return '';
  }
}

/**
 * Batch appends verified reservation records to their matching school tabs.
 * Uses LockService so 3-5+ staff phones can sync simultaneously without conflicts.
 */
function handleSync_(payload, auth) {
  const records = Array.isArray(payload.records) ? payload.records : [];
  if (records.length === 0) {
    return jsonResponse_({ ok: true, syncedIds: [], duplicateIds: [], createdTabs: [] });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(25000);

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    // Use verified JWT encoderId when signed in via JWT (non-spoofable!)
    const encoderName =
      auth.method === 'JWT'
        ? auth.encoderId
        : cleanUpper_(payload.encoderName || auth.encoderId || 'UNKNOWN');
    const auditSheet = getOrCreateAuditSheet_(ss);
    const seenClientIds = getExistingAuditClientIds_(auditSheet);
    const auditRows = [];
    const bySchool = {};

    records.forEach(function (rec) {
      const schoolTab = normalizeSchoolName_(rec.schoolName || 'UNASSIGNED SCHOOL');
      if (!bySchool[schoolTab]) {
        bySchool[schoolTab] = [];
      }
      bySchool[schoolTab].push(rec);
    });

    const syncedIds = [];
    const duplicateIds = [];
    const createdTabs = [];
    const nowIso = new Date().toISOString();

    Object.keys(bySchool).forEach(function (tabName) {
      const result = getOrCreateSchoolSheet_(ss, tabName);
      const sheet = result.sheet;
      if (result.created) {
        createdTabs.push(tabName);
      }

      const existing = getExistingKeys_(sheet);
      const rowsToAppend = [];

      bySchool[tabName].forEach(function (rec) {
        const clientId = String(rec.id || '').trim();
        const cleanLrn = cleanDigits_(rec.lrn);
        const cleanLast = cleanUpper_(rec.lastName);
        const cleanFirst = cleanUpper_(rec.firstName);
        const fullName = (cleanLast + ', ' + cleanFirst).trim();
        const nameKey = cleanLast && cleanFirst ? cleanLast + '|' + cleanFirst : '';

        // 1) True idempotency: if this exact client UUID was already synced, skip safely
        if (clientId && seenClientIds[clientId]) {
          syncedIds.push(clientId);
          return;
        }

        // 2) Duplicate check by 12-digit LRN, or LAST|FIRST when LRN is blank
        if (cleanLrn && cleanLrn.length === 12 && existing.lrns[cleanLrn]) {
          duplicateIds.push(clientId);
          auditRows.push([nowIso, encoderName, clientId, tabName, cleanLrn, fullName, 'DUPLICATE_LRN']);
          return;
        }
        if ((!cleanLrn || cleanLrn.length !== 12) && nameKey && existing.names[nameKey]) {
          duplicateIds.push(clientId);
          auditRows.push([nowIso, encoderName, clientId, tabName, cleanLrn, fullName, 'DUPLICATE_NAME']);
          return;
        }

        if (clientId) {
          seenClientIds[clientId] = true;
        }
        if (cleanLrn && cleanLrn.length === 12) {
          existing.lrns[cleanLrn] = true;
        }
        if (nameKey) {
          existing.names[nameKey] = true;
        }

        rowsToAppend.push([
          cleanLast,
          cleanFirst,
          cleanUpper_(rec.middleName),
          cleanLrn,
          cleanDigits_(rec.age),
          cleanSex_(rec.sex),
          cleanUpper_(rec.fbName),
          cleanEmail_(rec.email),
          cleanPhone_(rec.studentContact),
          cleanUpper_(rec.guardianName),
          cleanPhone_(rec.guardianContact),
          tabName,
          cleanUpper_(rec.gradeSection),
          cleanUpper_(rec.adviserName),
        ]);
        syncedIds.push(clientId);
        auditRows.push([nowIso, encoderName, clientId, tabName, cleanLrn, fullName, 'SYNCED']);
      });

      if (rowsToAppend.length > 0) {
        const startRow = Math.max(sheet.getLastRow() + 1, 2);
        const numRows = rowsToAppend.length;

        sheet.getRange(startRow, 4, numRows, 1).setNumberFormat('@');
        sheet.getRange(startRow, 9, numRows, 1).setNumberFormat('@');
        sheet.getRange(startRow, 11, numRows, 1).setNumberFormat('@');

        const range = sheet.getRange(startRow, 1, numRows, HEADERS.length);
        range.setValues(rowsToAppend);
        range
          .setFontFamily('Calibri')
          .setFontSize(11)
          .setFontWeight('normal')
          .setVerticalAlignment('middle');
        sheet.setRowHeights(startRow, numRows, 21);
      }
    });

    if (auditRows.length > 0) {
      const auditStart = Math.max(auditSheet.getLastRow() + 1, 2);
      auditSheet.getRange(auditStart, 5, auditRows.length, 1).setNumberFormat('@');
      auditSheet.getRange(auditStart, 1, auditRows.length, 7).setValues(auditRows);
      try {
        rebuildHistory_(ss);
      } catch (histErr) {
        // History is a convenience view; the students are already saved, so never fail the sync over it.
        console.warn('History update failed: ' + histErr);
      }
    }

    SpreadsheetApp.flush();

    return jsonResponse_({
      ok: true,
      syncedIds: syncedIds,
      duplicateIds: duplicateIds,
      createdTabs: createdTabs,
    });
  } finally {
    lock.releaseLock();
  }
}

/* =========================================================================
 * Native HS256 JWT Helpers (RFC 7519 — zero external libraries)
 * ========================================================================= */

function getJwtSecret_(props) {
  return (props.getProperty('JWT_SECRET') || props.getProperty('API_SECRET') || '').trim();
}

function base64UrlEncodeString_(str) {
  return Utilities.base64EncodeWebSafe(str, Utilities.Charset.UTF_8).replace(/=+$/, '');
}

function base64UrlEncodeBytes_(bytes) {
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}

function base64UrlDecodeString_(b64url) {
  let padded = String(b64url || '').replace(/-/g, '+').replace(/_/g, '/');
  while (padded.length % 4 !== 0) {
    padded += '=';
  }
  const bytes = Utilities.base64Decode(padded);
  return Utilities.newBlob(bytes).getDataAsString('UTF-8');
}

function signJwt_(payloadObj, secret) {
  const headerB64 = base64UrlEncodeString_(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncodeString_(JSON.stringify(payloadObj));
  const signingInput = headerB64 + '.' + payloadB64;
  const sigBytes = Utilities.computeHmacSha256Signature(signingInput, secret);
  const sigB64 = base64UrlEncodeBytes_(sigBytes);
  return signingInput + '.' + sigB64;
}

function verifyJwt_(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) {
    return { ok: false, error: 'Malformed JWT token.' };
  }
  const signingInput = parts[0] + '.' + parts[1];
  const expectedSigBytes = Utilities.computeHmacSha256Signature(signingInput, secret);
  const expectedSigB64 = base64UrlEncodeBytes_(expectedSigBytes);

  if (!timingSafeEqual_(parts[2], expectedSigB64)) {
    return { ok: false, error: 'Invalid JWT signature.' };
  }

  let payloadObj;
  try {
    payloadObj = JSON.parse(base64UrlDecodeString_(parts[1]));
  } catch (err) {
    return { ok: false, error: 'Corrupted JWT payload.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payloadObj.exp && nowSec > Number(payloadObj.exp)) {
    return { ok: false, error: 'JWT session expired. Please sign in again on the Settings tab.' };
  }

  return { ok: true, payload: payloadObj };
}

function timingSafeEqual_(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

/* =========================================================================
 * Internal Sheet Helpers
 * ========================================================================= */

function getOrCreateEncodersSheet_(ss) {
  let sheet = ss.getSheetByName(ENCODERS_SHEET_NAME);
  if (sheet) return sheet;

  sheet = ss.insertSheet(ENCODERS_SHEET_NAME);
  sheet.getRange(1, 1, 1, 4).setValues([['ENCODER_ID', 'PIN', 'ROLE', 'ACTIVE']]);
  sheet.getRange(1, 1, 1, 4).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.getRange('B:B').setNumberFormat('@');
  sheet.getRange(2, 1, 1, 4).setValues([['ENCODER-01', '1234', 'ENCODER', 'TRUE']]);
  sheet.hideSheet();
  return sheet;
}

function findEncoder_(encSheet, encoderId) {
  const target = cleanUpper_(encoderId);
  const lastRow = encSheet.getLastRow();
  if (lastRow < 2) return null;

  const vals = encSheet.getRange(2, 1, lastRow - 1, 4).getDisplayValues();
  for (let i = 0; i < vals.length; i++) {
    const id = cleanUpper_(vals[i][0]);
    if (id === target) {
      const activeRaw = String(vals[i][3] || '').trim().toUpperCase();
      return {
        encoderId: id,
        pin: String(vals[i][1] || '').trim(),
        role: cleanUpper_(vals[i][2] || 'ENCODER'),
        active: activeRaw === 'TRUE' || activeRaw === 'YES' || activeRaw === '1',
      };
    }
  }
  return null;
}

function getOrCreateSchoolSheet_(ss, tabName) {
  let sheet = ss.getSheetByName(tabName);
  if (sheet) {
    return { sheet: sheet, created: false };
  }

  sheet = ss.insertSheet(tabName);
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  formatSchoolSheet_(sheet);

  return { sheet: sheet, created: true };
}

function getExistingKeys_(sheet) {
  const lrns = {};
  const names = {};
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { lrns: lrns, names: names };

  const values = sheet.getRange(2, 1, lastRow - 1, 4).getDisplayValues();
  for (let i = 0; i < values.length; i++) {
    const last = cleanUpper_(values[i][0]);
    const first = cleanUpper_(values[i][1]);
    const lrn = cleanDigits_(values[i][3]);
    if (lrn && lrn.length === 12) {
      lrns[lrn] = true;
    }
    if (last && first) {
      names[last + '|' + first] = true;
    }
  }
  return { lrns: lrns, names: names };
}

function getOrCreateAuditSheet_(ss) {
  let sheet = ss.getSheetByName(AUDIT_SHEET_NAME);
  if (sheet) return sheet;

  sheet = ss.insertSheet(AUDIT_SHEET_NAME);
  const auditHeaders = [
    'TIMESTAMP',
    'ENCODER',
    'CLIENT_ID',
    'SCHOOL_TAB',
    'LRN',
    'FULL_NAME',
    'STATUS',
  ];
  sheet.getRange(1, 1, 1, auditHeaders.length).setValues([auditHeaders]);
  sheet.getRange(1, 1, 1, auditHeaders.length).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.getRange('E:E').setNumberFormat('@');
  sheet.hideSheet();
  return sheet;
}

function getExistingAuditClientIds_(auditSheet) {
  const map = {};
  const lastRow = auditSheet.getLastRow();
  if (lastRow < 2) return map;

  const values = auditSheet.getRange(2, 3, lastRow - 1, 1).getDisplayValues();
  for (let i = 0; i < values.length; i++) {
    const id = String(values[i][0] || '').trim();
    if (id) map[id] = true;
  }
  return map;
}

// Keep in sync with normalizeSchoolName in mobile/src/types/reservation.ts.
function normalizeSchoolName_(name) {
  const cleaned = sanitizeSheetName_(name);
  if (cleaned.indexOf('BAGONG SILANGAN') !== -1 || /\bBSHS\b/.test(cleaned)) return 'BAGONG SILANGAN HIGH SCHOOL';
  if (cleaned.indexOf('BATASAN') !== -1 || /\b(?:BHNHS|BHNS|BHS)\b/.test(cleaned)) return 'BATASAN HIGH SCHOOL';
  if (cleaned.indexOf('CULIAT') !== -1 || /\bCHS\b/.test(cleaned)) return 'CULIAT HIGH SCHOOL';
  // Grade-only text ("GR. 10", "G10", "10") must never become a new school tab.
  if (/^(?:GR(?:ADE)?\.?\s*|G\s*)?\d{1,2}(?!\d)/.test(cleaned)) return 'UNASSIGNED SCHOOL';
  return SCHOOL_ALIASES[cleaned] || cleaned;
}

function sanitizeSheetName_(name) {
  const cleaned = String(name || '')
    .trim()
    .toUpperCase()
    .replace(/[\[\]\*\?\/\\:]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 99);
  return cleaned || 'UNASSIGNED SCHOOL';
}

function cleanUpper_(val) {
  return String(val || '').trim().toUpperCase();
}

function cleanEmail_(val) {
  return String(val || '').trim().toLowerCase();
}

function cleanDigits_(val) {
  return String(val || '').replace(/\D/g, '');
}

function cleanSex_(val) {
  const s = String(val || '').trim().toUpperCase();
  if (s.startsWith('M')) return 'M';
  if (s.startsWith('F')) return 'F';
  return '';
}

function cleanPhone_(val) {
  const d = cleanDigits_(val);
  if (d.length === 10 && d.startsWith('9')) {
    return '0' + d;
  }
  if (d.length === 12 && d.startsWith('63')) {
    return '0' + d.slice(2);
  }
  return d;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
