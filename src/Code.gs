/**
 * AnonFlow - Data Anonymization for Google Sheets
 * Helps users anonymize sensitive data while maintaining data utility for analysis
 */

const VERSION = '1.1.0';
const METHODS = ['hash', 'mask', 'partial_mask', 'scramble', 'replace', 'categorize'];
const METHOD_LABELS = { hash: 'Hash', mask: 'Mask', partial_mask: 'Partial mask', scramble: 'Scramble', replace: 'Replace', categorize: 'Categorize' };
const SALT_MODES = ['spreadsheet', 'custom'];
const LOGS_PROPERTY = 'ANONFLOW_LOGS';
const TEMPLATE_PROPERTY_PREFIX = 'ANONFLOW_TEMPLATE_';
const LEGACY_TEMPLATES_PROPERTY = 'ANONFLOW_TEMPLATES';
const MAX_LOG_ENTRIES = 100;
const MAX_PROPERTY_BYTES = 8500;
const MAX_TEMPLATE_RULES = 50;
const PERSONAL_HEADER = /name|address|street|city|zip|postal|ssn|passport|\bid\b|identifier|note|comment|account|iban/i;
const NUMERIC_BAND_HEADER = /\bage\b|salary|income|amount|balance|price|revenue|total|score/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Predefined templates. When a template is applied, each rule goes to every column whose header
 * matches `headers` or whose detected type is in `types`; a rule that matches no column is added
 * without a column, for the user to choose one.
 */
const PREDEFINED_TEMPLATES = [
  {
    id: 'pii',
    name: 'PII Data Template',
    description: 'Common template for personally identifiable information',
    rules: [
      { method: 'hash', hashType: 'sha256', description: 'Hash names and IDs', headers: /name|\bid\b|identifier|ssn|passport/i },
      { method: 'mask', description: 'Mask email addresses', headers: /e-?mail/i, types: ['email'] },
      { method: 'partial_mask', keepStart: 2, keepEnd: 2, description: 'Partial mask phone numbers', headers: /phone|mobile|\btel|\bcell/i, types: ['phone'] },
      { method: 'categorize', categories: [
        { min: 18, max: 25, label: '18-25' },
        { min: 26, max: 35, label: '26-35' },
        { min: 36, max: 50, label: '36-50' },
        { min: 51, max: 100, label: '50+' }
      ], description: 'Categorize ages', headers: /\bage\b/i }
    ]
  },
  {
    id: 'financial',
    name: 'Financial Data Template',
    description: 'Template for financial and sensitive numeric data',
    rules: [
      { method: 'hash', hashType: 'sha256', description: 'Hash account numbers', headers: /account|iban|acct|routing/i },
      { method: 'partial_mask', keepStart: 4, keepEnd: 4, description: 'Mask card numbers', headers: /card|\bpan\b/i },
      // The first range that contains an amount wins, so amounts with cents (1000.50) fall in a band too.
      { method: 'categorize', categories: [
        { min: 0, max: 1000, label: 'Low' },
        { min: 1000, max: 10000, label: 'Medium' },
        { min: 10000, max: 100000, label: 'High' }
      ], description: 'Categorize amounts', headers: /amount|salary|income|balance|price|total|revenue/i }
    ]
  },
  {
    id: 'research',
    name: 'Research Data Template',
    description: 'Template for research and survey data',
    rules: [
      { method: 'scramble', description: 'Scramble participant IDs', headers: /participant|subject|respondent|\bid\b/i },
      { method: 'replace', replacement: 'PARTICIPANT', description: 'Replace names', headers: /name/i },
      { method: 'categorize', description: 'Categorize responses', headers: /response|answer|rating/i }
    ]
  }
];

/**
 * Creates the add-on menu when the spreadsheet opens
 */
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createAddonMenu()
    .addItem('Open Anonymization Panel', 'showSidebar')
    .addSeparator()
    .addItem('Help & About AnonFlow', 'showAbout')
    .addToUi();
}

/**
 * Shows the main sidebar interface
 */
function showSidebar() {
  const html = HtmlService.createHtmlOutputFromFile('Sidebar')
    .setTitle('AnonFlow - Data Anonymization');
  SpreadsheetApp.getUi().showSidebar(html);
}

/**
 * Shows information about the add-on: how to use it and what each method can and cannot undo
 */
function showAbout() {
  const html = HtmlService.createHtmlOutputFromFile('Help').setWidth(640).setHeight(620);
  SpreadsheetApp.getUi().showModalDialog(html, `AnonFlow ${VERSION}: help and about`);
}

/**
 * Gets information about the current sheet, or the sheet the sidebar analyzed. The first row holds
 * the column headers. Everything returned is plain text or numbers: google.script.run cannot send
 * dates to the sidebar.
 * @param {(Object|string)=} sheetRef - { sheetId, sheetName } or a sheet name; the active sheet when omitted
 */
function getSheetInfo(sheetRef) {
  try {
    const sheet = sourceSheet_(sheetRef);
    const data = readSheet_(sheet);
    const columnInfo = data.headers.map((header, index) => {
      const values = [];
      const displays = [];
      for (let r = 1; r < data.values.length; r++) {
        if (isBlank_(data.values[r][index])) continue;
        values.push(data.values[r][index]);
        displays.push(data.displays[r][index]);
      }
      const type = analyzeColumnType(values, displays);
      const distinct = new Set(displays.map(text => text.trim().toLowerCase())).size;
      return {
        name: header,
        index: index,
        type: type,
        samples: displays.slice(0, 3),
        count: values.length,
        suggestedMethod: suggestMethod_(type, header, values.length, distinct)
      };
    });

    return {
      sheetId: sheet.getSheetId(),
      sheetName: sheet.getName(),
      numRows: data.values.length - 1,
      numCols: data.headers.length,
      headers: data.headers,
      columnInfo: columnInfo
    };
  } catch (error) {
    console.error('Error getting sheet info:', error);
    return { error: errorMessage_(error) };
  }
}

/**
 * A starting point for a column's method: emails are masked, phone numbers partially masked, and
 * text or numbers that look personal (by header, or mostly unique values) hashed; amounts and ages
 * can be grouped into ranges. Columns such as a status or category get no suggestion.
 */
function suggestMethod_(type, header, count, distinct) {
  if (type === 'email') return 'mask';
  if (type === 'phone') return 'partial_mask';
  if (type === 'number' && NUMERIC_BAND_HEADER.test(header)) return 'categorize';
  if ((type === 'text' || type === 'number') && (PERSONAL_HEADER.test(header) || (count >= 3 && distinct / count >= 0.8))) return 'hash';
  return '';
}

/**
 * Analyzes the type of data in a column from up to 50 non-empty values
 * @return {string} email, phone, number, date, text or empty
 */
function analyzeColumnType(values, displays) {
  if (!values.length) return 'empty';
  const sample = values.slice(0, 50);
  const counts = { email: 0, phone: 0, number: 0, date: 0 };
  sample.forEach((value, i) => {
    const shown = String(displays ? displays[i] : value).trim();
    if (isDate_(value)) counts.date++;
    else if (typeof value === 'number') counts.number++;
    else if (EMAIL_PATTERN.test(shown)) counts.email++;
    else if (looksLikePhone_(shown)) counts.phone++;
  });
  const share = key => counts[key] / sample.length > 0.7;
  if (share('email')) return 'email';
  if (share('phone')) return 'phone';
  if (share('number')) return 'number';
  if (share('date')) return 'date';
  return 'text';
}

/** Phone-like text: 7 or more digits with separators or a leading +, and not a date such as 2024-01-15. */
function looksLikePhone_(text) {
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(text) || /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(text)) return false;
  return /^\+?[\d\s().-]{7,20}$/.test(text) && /[\s().+-]/.test(text) && text.replace(/\D/g, '').length >= 7;
}

/**
 * Applies anonymization to the analyzed sheet. The result goes to a new sheet (the default), or
 * replaces the original values of the rule columns, which only happens on exactly what the user
 * confirmed (see prepareAnonymization). The header row is never changed.
 * @param {Object} config - { sheetId, sheetName, outputOption, rules: [{ enabled, columnIndex, columnName, method, options }], confirmation }
 */
function anonymizeData(config) {
  try {
    const settings = config || {};
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = sourceSheet_(settings);
    const data = readSheet_(sheet);
    if (data.values.length < 2) throw new Error('There are no data rows below the header row to anonymize.');
    const rules = normalizeRules_(settings, data.headers);
    const replaceInPlace = settings.outputOption === 'replace';
    if (replaceInPlace) checkConfirmation_(settings.confirmation, sheet, data, rules);

    const ctx = { timeZone: spreadsheet.getSpreadsheetTimeZone() };
    const width = data.headers.length;
    const result = data.values.map(row => row.slice());
    const columns = rules.map(rule => {
      const column = applyAnonymizationRule(data, rule, ctx);
      column.forEach((value, i) => {
        result[i + 1][rule.columnIndex] = value;
      });
      return column;
    });

    let targetSheet = sheet;
    if (replaceInPlace) {
      // Only the cells of the rule columns below the header are written; every other cell,
      // formulas included, stays as it is.
      rules.forEach((rule, k) => {
        sheet.getRange(2, rule.columnIndex + 1, columns[k].length, 1).setValues(columns[k].map(value => [asCellValue_(value)]));
      });
    } else {
      // Always a new sheet with an unused name: an existing sheet is never cleared or overwritten.
      targetSheet = spreadsheet.insertSheet(uniqueSheetName_(spreadsheet, `${sheet.getName()} (anonymized)`));
      const output = targetSheet.getRange(1, 1, result.length, width);
      output.setValues(result.map(row => row.map(asCellValue_)));
      output.setNumberFormats(sheet.getRange(1, 1, result.length, width).getNumberFormats());

      // Format header row
      targetSheet.getRange(1, 1, 1, width).setFontWeight('bold').setBackground('#f0f0f0');
      targetSheet.setFrozenRows(1);
    }

    // Save anonymization log
    saveAnonymizationLog_(sheet.getName(), targetSheet.getName(), replaceInPlace, rules, result.length - 1);

    return {
      success: true,
      processedColumns: rules.length,
      targetSheet: targetSheet.getName(),
      outputOption: replaceInPlace ? 'replace' : 'new_sheet',
      recordsProcessed: result.length - 1
    };
  } catch (error) {
    console.error('Error during anonymization:', error);
    return { success: false, error: errorMessage_(error) };
  }
}

/**
 * Checks the rules against the sheet and describes what "Replace data" will overwrite, for the
 * confirmation in the sidebar. Changes nothing. The returned `confirmation` must be passed back to
 * anonymizeData unchanged.
 * @param {Object} config - as for anonymizeData
 */
function prepareAnonymization(config) {
  try {
    const settings = config || {};
    const sheet = sourceSheet_(settings);
    const data = readSheet_(sheet);
    const rows = data.values.length - 1;
    if (rows < 1) throw new Error('There are no data rows below the header row to anonymize.');
    const rules = normalizeRules_(settings, data.headers);
    const count = rules.length === 1 ? '1 column' : `${rules.length} columns`;
    return {
      success: true,
      sheetName: sheet.getName(),
      rows: rows,
      columns: rules.map(rule => `${rule.columnName} (column ${columnToLetter_(rule.columnIndex + 1)}): ${METHOD_LABELS[rule.method]}`),
      message: `Replace the original values in ${count} of "${sheet.getName()}", rows 2 to ${rows + 1} (${rows} ${rows === 1 ? 'row' : 'rows'})? ` +
        'The header row and the other columns are not changed. AnonFlow cannot undo this: only File > Version history can bring the original values back.',
      confirmation: { sheetId: sheet.getSheetId(), rows: rows, signature: rulesSignature_(rules) }
    };
  } catch (error) {
    return { success: false, error: errorMessage_(error) };
  }
}

/**
 * "Replace data" overwrites the user's own values, so it only runs on exactly what was confirmed:
 * the same sheet, the same number of data rows, and the same columns, methods and options.
 */
function checkConfirmation_(confirmation, sheet, data, rules) {
  if (!confirmation || typeof confirmation !== 'object' || typeof confirmation.signature !== 'string') {
    throw new Error('Replace data overwrites the original values, so it only runs after you confirm the columns and rows it changes. Nothing was changed.');
  }
  const rows = data.values.length - 1;
  if (Number(confirmation.sheetId) !== sheet.getSheetId() || Number(confirmation.rows) !== rows || confirmation.signature !== rulesSignature_(rules)) {
    throw new Error(`"${sheet.getName()}" or the rules changed after you confirmed (the sheet now has ${rows} data ${rows === 1 ? 'row' : 'rows'}). Nothing was changed; check the rules and confirm again.`);
  }
}

function rulesSignature_(rules) {
  return JSON.stringify(rules.map(rule => [rule.columnIndex, rule.columnName, rule.method, rule.options]));
}

/**
 * Generates anonymization preview for a column: the first 5 non-empty values and what they become,
 * computed by exactly the code that anonymizes the sheet.
 * @param {(Object|string)=} sheetRef - { sheetId, sheetName, columnName } or a sheet name
 */
function previewAnonymization(columnIndex, method, options, sheetRef) {
  try {
    const sheet = sourceSheet_(sheetRef);
    const data = readSheet_(sheet);
    const columnName = sheetRef && typeof sheetRef === 'object' ? sheetRef.columnName : '';
    const rule = normalizeRule_({ columnIndex: columnIndex, columnName: columnName, method: method, options: options || {} }, data.headers, 1);
    const c = rule.columnIndex;
    const original = [];
    const anonymized = [];
    if (rule.method === 'scramble') {
      const rows = data.displays.slice(1).map(row => row[c]);
      const order = scrambleArray(rows.map((value, i) => i));
      for (let i = 0; i < rows.length && i < 5; i++) {
        original.push(rows[i]);
        anonymized.push(rows[order[i]]);
      }
      return { original: original, anonymized: anonymized, note: 'Scrambling is random: this is one possible order.' };
    }
    const column = applyAnonymizationRule(data, rule, { timeZone: SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() });
    for (let r = 1; r < data.values.length && original.length < 5; r++) {
      if (isBlank_(data.values[r][c])) continue;
      original.push(data.displays[r][c]);
      anonymized.push(String(column[r - 1]));
    }
    const note = rule.method === 'replace' && rule.options.numbered ? 'Numbers are handed out in random order: this is one possible numbering.' : '';
    return { original: original, anonymized: anonymized, note: note };
  } catch (error) {
    console.error('Error generating preview:', error);
    return { error: errorMessage_(error) };
  }
}

/**
 * Applies a specific anonymization rule to the data rows of its column. Returns the new values
 * (index 0 is row 2).
 */
function applyAnonymizationRule(data, rule, ctx) {
  const c = rule.columnIndex;
  const options = rule.options;
  const values = data.values.slice(1).map(row => row[c]);
  const displays = data.displays.slice(1).map(row => row[c]);

  switch (rule.method) {
    case 'scramble':
      return scrambleArray(values);

    case 'hash': {
      const salt = saltFor_(options);
      const cache = new Map();
      return values.map(value => {
        if (isBlank_(value)) return '';
        const text = canonicalText_(value, ctx.timeZone, options.ignoreCase);
        if (!cache.has(text)) cache.set(text, hashValue(text, options.algorithm, salt));
        return cache.get(text);
      });
    }

    case 'mask':
      return values.map((value, i) => (isBlank_(value) ? '' : maskValue(displays[i], options.maskPattern)));

    case 'partial_mask':
      return values.map((value, i) => (isBlank_(value) ? '' : partialMask(displays[i], options.keepStart, options.keepEnd)));

    case 'replace': {
      if (!options.numbered) return values.map(value => (isBlank_(value) ? '' : options.replacement));
      // Same value, same label; labels are handed out in random order and the mapping is not kept.
      const keys = [];
      const seen = new Map();
      values.forEach(value => {
        if (isBlank_(value)) return;
        const key = canonicalText_(value, ctx.timeZone, true);
        if (!seen.has(key)) {
          seen.set(key, true);
          keys.push(key);
        }
      });
      const labels = new Map();
      scrambleArray(keys).forEach((key, i) => labels.set(key, `${options.replacement} ${i + 1}`));
      return values.map(value => (isBlank_(value) ? '' : labels.get(canonicalText_(value, ctx.timeZone, true))));
    }

    case 'categorize':
      return values.map((value, i) => (isBlank_(value) ? '' : categorizeValue(value, displays[i], options)));

    default:
      throw new Error(`Unknown anonymization method: ${rule.method}`);
  }
}

/**
 * Scrambles array elements randomly
 */
function scrambleArray(arr) {
  const scrambled = [...arr];
  for (let i = scrambled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [scrambled[i], scrambled[j]] = [scrambled[j], scrambled[i]];
  }
  return scrambled;
}

/**
 * Property key holding this document's hash salt.
 */
const ANONFLOW_SALT_PROPERTY = 'anonflow_hash_salt';

/**
 * Returns this document's random hash salt, creating it on first use.
 *
 * Unsalted digests of emails, phone numbers and names are trivially reversed
 * with rainbow tables. A per-document salt defeats that while keeping hashes
 * stable inside the document, so repeated runs still join up. The trade-off is
 * that the same input hashes differently in a different spreadsheet.
 */
function getDocumentSalt_() {
  const properties = PropertiesService.getDocumentProperties();
  let salt = properties.getProperty(ANONFLOW_SALT_PROPERTY);

  if (!salt) {
    // Under a lock, so two first runs at the same moment cannot store two different salts.
    salt = withDocumentLock_(() => {
      let stored = properties.getProperty(ANONFLOW_SALT_PROPERTY);
      if (!stored) {
        stored = Utilities.getUuid() + Utilities.getUuid();
        properties.setProperty(ANONFLOW_SALT_PROPERTY, stored);
      }
      return stored;
    });
  }

  return salt;
}

/**
 * The salt of a hash rule: the user's own salt (the same codes in every spreadsheet that uses it)
 * or this document's secret salt.
 */
function saltFor_(options) {
  return options.salt === 'custom' ? options.customSalt : getDocumentSalt_();
}

/**
 * Hashes a value with a salt (the document salt unless another one is given). SHA-256 unless MD5
 * is explicitly requested by an older saved rule.
 */
function hashValue(value, type, salt) {
  const bytes = Utilities.computeDigest(
    type === 'md5' ? Utilities.DigestAlgorithm.MD5 : Utilities.DigestAlgorithm.SHA_256,
    (salt === undefined ? getDocumentSalt_() : salt) + '|' + value,
    Utilities.Charset.UTF_8
  );

  return bytes.map(byte => (byte + 256).toString(16).slice(-2)).join('');
}

/**
 * Maps a string onto one of `buckets` slots, deterministically within this
 * document. Used so identical inputs always land in the same category.
 */
function stableBucketFor_(value, buckets) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    getDocumentSalt_() + '|category|' + value,
    Utilities.Charset.UTF_8
  );

  let acc = 0;
  for (let i = 0; i < 4; i++) {
    acc = (acc * 256 + ((bytes[i] + 256) % 256)) % 2147483647;
  }

  return acc % buckets;
}

/**
 * Masks a value with a pattern: emails keep their first character and domain; other values keep
 * the first and last 2 characters when they have 8 or more, the first character when they have 5
 * to 7, and nothing when shorter.
 */
function maskValue(value, pattern) {
  const trimmed = String(value).trim();
  if (EMAIL_PATTERN.test(trimmed)) {
    const at = trimmed.lastIndexOf('@');
    return Array.from(trimmed.slice(0, at))[0] + pattern + trimmed.slice(at);
  }
  const characters = Array.from(trimmed);
  if (characters.length <= 4) return pattern;
  if (characters.length < 8) return characters[0] + pattern;
  return characters.slice(0, 2).join('') + pattern + characters.slice(-2).join('');
}

/**
 * Partial masking keeping start and end characters
 */
function partialMask(value, keepStart, keepEnd) {
  const characters = Array.from(String(value).trim());
  if (characters.length <= keepStart + keepEnd) return '*'.repeat(characters.length);
  const start = characters.slice(0, keepStart).join('');
  const end = keepEnd > 0 ? characters.slice(characters.length - keepEnd).join('') : '';
  return start + '*'.repeat(Math.max(4, characters.length - keepStart - keepEnd)) + end;
}

/**
 * Categorizes a value: a number by the first range that contains it, text by the group that
 * lists it (ignoring upper/lower case), and other text by one of the plain labels, the same label
 * for the same text every time. Anything else gets the "other" label.
 */
function categorizeValue(value, displayValue, options) {
  const categories = options.categories;
  const number = parseNumber_(value);
  if (!isNaN(number)) {
    for (let i = 0; i < categories.ranges.length; i++) {
      const range = categories.ranges[i];
      if (number >= range.min && number <= range.max) return range.label;
    }
  }
  const text = String(displayValue).trim().toLowerCase();
  for (let i = 0; i < categories.groups.length; i++) {
    if (categories.groups[i].values.indexOf(text) !== -1) return categories.groups[i].label;
  }
  if (isNaN(number) && categories.labels.length) {
    // Text categorization must be deterministic: a random pick would send the
    // same input to different categories on every cell, destroying data utility.
    return categories.labels[stableBucketFor_(text, categories.labels.length)];
  }
  return options.otherLabel;
}

/**
 * Parses categories from the sidebar text, one per line: "min-max: label" (number range),
 * "label: value1, value2" (text group) or a plain "label" (text values are spread over the plain
 * labels). Also accepts a list of { min, max, label }, { label, values } or { label } objects, as
 * saved by version 1.0.
 */
function parseCategories_(input) {
  const ranges = [];
  const groups = [];
  const labels = [];
  const addRange = (min, max, label, source) => {
    if (min > max) throw new Error(`In "${source}" the first number must not be larger than the second.`);
    ranges.push({ min: min, max: max, label: label });
  };
  if (Array.isArray(input)) {
    input.forEach(item => {
      const label = item && item.label !== undefined ? cleanText_(item.label) : '';
      if (!label) throw new Error('Every category needs a label.');
      if (item.min !== undefined && item.max !== undefined && item.min !== null && item.max !== null && isFinite(item.min) && isFinite(item.max)) addRange(Number(item.min), Number(item.max), label, label);
      else if (Array.isArray(item.values) && item.values.length) groups.push({ label: label, values: item.values.map(v => cleanText_(v).toLowerCase()) });
      else labels.push(label);
    });
  } else {
    String(input === null || input === undefined ? '' : input).split(/\r?\n/).forEach(line => {
      const text = line.trim();
      if (!text) return;
      const range = /^(-?\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(-?\d+(?:\.\d+)?)\s*:\s*(.+)$/i.exec(text);
      if (range) {
        addRange(Number(range[1]), Number(range[2]), range[3].trim(), text);
        return;
      }
      const colon = text.indexOf(':');
      if (colon < 0) {
        labels.push(text);
        return;
      }
      const label = text.slice(0, colon).trim();
      const values = text.slice(colon + 1).split(',').map(v => v.trim()).filter(Boolean);
      if (!label || !values.length) {
        throw new Error(`"${text}" is not a category. Use "min-max: label" for number ranges, "label: value1, value2" for text values, or a label on its own.`);
      }
      groups.push({ label: label, values: values.map(v => v.toLowerCase()) });
    });
  }
  return { ranges: ranges, groups: groups, labels: labels };
}

function categoriesToText_(categories) {
  return categories.ranges.map(range => `${range.min}-${range.max}: ${range.label}`)
    .concat(categories.groups.map(group => `${group.label}: ${group.values.join(', ')}`))
    .concat(categories.labels)
    .join('\n');
}

/**
 * Validates the enabled rules of a configuration (on every request, so nothing is written when a
 * rule is invalid).
 */
function normalizeRules_(config, headers) {
  const rules = config && Array.isArray(config.rules) ? config.rules : [];
  if (!rules.length) throw new Error('Add at least one anonymization rule.');
  const enabled = rules.filter(rule => rule && rule.enabled !== false);
  if (!enabled.length) throw new Error('Enable at least one rule.');
  const normalized = enabled.map((rule, i) => normalizeRule_(rule, headers, i + 1));
  const seen = {};
  normalized.forEach(rule => {
    if (seen[rule.columnIndex]) throw new Error(`Column "${rule.columnName}" has more than one rule. Keep one rule per column.`);
    seen[rule.columnIndex] = true;
  });
  return normalized;
}

function normalizeRule_(rule, headers, position) {
  const label = `Rule ${position}`;
  const columnIndex = Number(rule.columnIndex);
  if (rule.columnIndex === '' || !Number.isInteger(columnIndex) || columnIndex < 0) throw new Error(`${label}: choose a column.`);
  if (columnIndex >= headers.length) throw new Error(`${label}: the sheet has no column ${columnToLetter_(columnIndex + 1)}. Analyze the sheet again.`);
  // The column must still be the one the user chose: a column inserted or moved since the analysis
  // would otherwise leave the chosen data unprotected and change another column.
  const expected = cleanText_(rule.columnName);
  if (expected && expected !== headers[columnIndex]) {
    throw new Error(`${label}: column ${columnToLetter_(columnIndex + 1)} is now "${headers[columnIndex]}", not "${expected}". The sheet changed after it was analyzed: click Analyze Current Sheet again. Nothing was changed.`);
  }
  const method = String(rule.method || '');
  if (METHODS.indexOf(method) === -1) throw new Error(`${label}: choose an anonymization method.`);
  // Options may be nested in rule.options (sidebar) or set on the rule itself (templates).
  const source = Object.assign({}, rule, rule.options || {});
  return { columnIndex: columnIndex, columnName: headers[columnIndex], method: method, options: normalizeOptions_(method, source, label) };
}

function normalizeOptions_(method, source, label) {
  const options = {};
  if (method === 'hash') {
    options.algorithm = (source.algorithm || source.hashType) === 'md5' ? 'md5' : 'sha256';
    options.salt = SALT_MODES.indexOf(source.salt) !== -1 ? source.salt : 'spreadsheet';
    options.customSalt = options.salt === 'custom' ? cleanText_(source.customSalt) : '';
    if (options.salt === 'custom' && !options.customSalt) throw new Error(`${label}: enter your own salt, or use the spreadsheet's secret salt.`);
    options.ignoreCase = source.ignoreCase !== false && source.ignoreCase !== 'false';
  } else if (method === 'mask') {
    options.maskPattern = source.maskPattern === undefined || source.maskPattern === null || source.maskPattern === '' ? '****' : String(source.maskPattern);
    if (options.maskPattern.length > 20) throw new Error(`${label}: the mask pattern must be 20 characters or fewer.`);
  } else if (method === 'partial_mask') {
    options.keepStart = wholeNumber_(source.keepStart, 2, `${label}: "Keep start" must be a whole number from 0 to 20.`);
    options.keepEnd = wholeNumber_(source.keepEnd, 2, `${label}: "Keep end" must be a whole number from 0 to 20.`);
  } else if (method === 'replace') {
    options.replacement = cleanText_(source.replacement) || 'ANONYMIZED';
    if (options.replacement.length > 100) throw new Error(`${label}: the replacement text must be 100 characters or fewer.`);
    options.numbered = source.numbered === true || source.numbered === 'true';
  } else if (method === 'categorize') {
    options.categories = parseCategories_(source.categoriesText !== undefined ? source.categoriesText : source.categories);
    if (!options.categories.ranges.length && !options.categories.groups.length && !options.categories.labels.length) {
      throw new Error(`${label}: enter at least one category, for example "18-25: Young adult" or "Management: CEO, CTO".`);
    }
    options.otherLabel = cleanText_(source.otherLabel) || 'Other';
  }
  return options;
}

function wholeNumber_(value, fallback, message) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 20) throw new Error(message);
  return number;
}

/**
 * Gets predefined anonymization templates
 */
function getAnonymizationTemplates() {
  return PREDEFINED_TEMPLATES.map(template => ({
    id: template.id,
    name: template.name,
    description: template.description,
    rules: template.rules.map(rule => ({ method: rule.method, description: rule.description }))
  }));
}

/**
 * Turns a predefined or saved template into rules for the columns of the analyzed sheet.
 * @param {Object} source - { type: 'predefined' | 'user', id, sheetId, sheetName }
 * @return {Object} { success, templateName, rules, unmatched }
 */
function getTemplateRules(source) {
  try {
    const request = source || {};
    const info = getSheetInfo({ sheetId: request.sheetId, sheetName: request.sheetName });
    if (info.error) throw new Error(info.error);
    const columns = info.columnInfo;
    const used = {};
    const rules = [];
    const unmatched = [];
    let name;
    if (request.type === 'predefined') {
      const template = PREDEFINED_TEMPLATES.filter(t => t.id === request.id)[0];
      if (!template) throw new Error('Template not found.');
      name = template.name;
      template.rules.forEach(rule => {
        const matches = columns.filter(col => !used[col.index] && ((rule.headers && rule.headers.test(col.name)) || (rule.types && rule.types.indexOf(col.type) !== -1)));
        if (!matches.length) unmatched.push(rule.description);
        (matches.length ? matches : [null]).forEach(col => {
          if (col) used[col.index] = true;
          rules.push({ columnIndex: col ? col.index : -1, columnName: col ? col.name : '', method: rule.method, options: templateOptions_(rule), description: rule.description });
        });
      });
    } else {
      const template = readUserTemplates_().filter(t => t.id === String(request.id))[0];
      if (!template) throw new Error('Template not found. It may have been deleted.');
      name = template.name;
      (template.rules || []).forEach(rule => {
        const wanted = cleanText_(rule.columnName).toLowerCase();
        const col = columns.filter(c => !used[c.index] && wanted && c.name.toLowerCase() === wanted)[0];
        if (col) used[col.index] = true;
        else unmatched.push(rule.columnName ? `${rule.columnName} (${rule.method})` : String(rule.method));
        rules.push({ columnIndex: col ? col.index : -1, columnName: col ? col.name : '', method: String(rule.method || ''), options: templateOptions_(rule) });
      });
    }
    return { success: true, templateName: name, rules: rules, unmatched: unmatched };
  } catch (error) {
    return { success: false, error: errorMessage_(error) };
  }
}

/** The options of a template rule (nested or flat), with categories as the text the sidebar edits. */
function templateOptions_(rule) {
  const options = Object.assign({}, rule.options || {});
  Object.keys(rule).forEach(key => {
    if (['id', 'enabled', 'columnIndex', 'columnName', 'method', 'description', 'headers', 'types', 'options'].indexOf(key) === -1) options[key] = rule[key];
  });
  if (options.categories !== undefined && options.categoriesText === undefined) {
    try {
      options.categoriesText = categoriesToText_(parseCategories_(options.categories));
    } catch (error) {
      options.categoriesText = '';
    }
  }
  delete options.categories;
  return options;
}

/**
 * Saves the current rules as a template for this user (available in all their spreadsheets)
 * @param {Object} template - { name, description, rules }
 */
function saveAnonymizationTemplate(template) {
  try {
    const data = template || {};
    const name = cleanText_(data.name);
    if (!name) throw new Error('Enter a template name.');
    if (name.length > 80) throw new Error('The template name must be 80 characters or fewer.');
    const description = cleanText_(data.description);
    if (description.length > 300) throw new Error('The description must be 300 characters or fewer.');
    const rules = Array.isArray(data.rules) ? data.rules : [];
    if (!rules.length) throw new Error('There are no rules to save.');
    if (rules.length > MAX_TEMPLATE_RULES) throw new Error(`A template can have up to ${MAX_TEMPLATE_RULES} rules.`);
    const saved = {
      id: Utilities.getUuid(),
      name: name,
      description: description,
      created: new Date().toISOString(),
      rules: rules.map((rule, i) => {
        const method = String(rule.method || '');
        if (METHODS.indexOf(method) === -1) throw new Error(`Rule ${i + 1}: choose an anonymization method.`);
        const source = Object.assign({}, rule, rule.options || {});
        const options = normalizeOptions_(method, source, `Rule ${i + 1}`);
        if (method === 'categorize') options.categoriesText = categoriesToText_(options.categories);
        delete options.categories;
        return { columnName: cleanText_(rule.columnName), method: method, options: options };
      })
    };
    const json = JSON.stringify(saved);
    if (byteLength_(json) > MAX_PROPERTY_BYTES) throw new Error('This template is too large to save. Remove some rules or shorten the categories.');
    PropertiesService.getUserProperties().setProperty(TEMPLATE_PROPERTY_PREFIX + saved.id, json);
    return { success: true, templateId: saved.id };
  } catch (error) {
    console.error('Error saving template:', error);
    return { success: false, error: errorMessage_(error) };
  }
}

/**
 * Gets user-saved templates
 */
function getUserTemplates() {
  const timeZone = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  return readUserTemplates_().map(template => ({
    id: template.id,
    name: String(template.name || ''),
    description: String(template.description || ''),
    created: formatDate_(template.created, timeZone),
    ruleCount: (template.rules || []).length
  }));
}

/**
 * Deletes a user template
 */
function deleteTemplate(templateId) {
  try {
    const id = String(templateId || '');
    const userProperties = PropertiesService.getUserProperties();
    if (id && userProperties.getProperty(TEMPLATE_PROPERTY_PREFIX + id)) {
      userProperties.deleteProperty(TEMPLATE_PROPERTY_PREFIX + id);
      return { success: true };
    }
    const removed = withDocumentLock_(() => {
      const properties = PropertiesService.getDocumentProperties();
      const legacy = parseJson_(properties.getProperty(LEGACY_TEMPLATES_PROPERTY), []);
      const kept = legacy.filter(t => String(t.id) !== id);
      if (kept.length === legacy.length) return false;
      properties.setProperty(LEGACY_TEMPLATES_PROPERTY, JSON.stringify(kept));
      return true;
    });
    if (!removed) throw new Error('Template not found. It may already have been deleted.');
    return { success: true };
  } catch (error) {
    console.error('Error deleting template:', error);
    return { success: false, error: errorMessage_(error) };
  }
}

/** Templates this user saved, plus templates version 1.0 saved in this spreadsheet. */
function readUserTemplates_() {
  const templates = [];
  const all = PropertiesService.getUserProperties().getProperties();
  Object.keys(all).forEach(key => {
    if (key.indexOf(TEMPLATE_PROPERTY_PREFIX) !== 0) return;
    const template = parseJson_(all[key], null);
    if (template && template.id) templates.push(template);
  });
  parseJson_(PropertiesService.getDocumentProperties().getProperty(LEGACY_TEMPLATES_PROPERTY), []).forEach(template => {
    if (template && template.id) templates.push(Object.assign({}, template, { id: String(template.id), legacy: true }));
  });
  return templates.sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')));
}

/**
 * Saves anonymization log for audit purposes. Only sheet names, column names and methods are
 * stored, never data values. Old entries are dropped so the log fits in one property.
 */
function saveAnonymizationLog_(sheetName, targetSheet, replaced, rules, records) {
  try {
    withDocumentLock_(() => {
      const properties = PropertiesService.getDocumentProperties();
      let logs = parseJson_(properties.getProperty(LOGS_PROPERTY), []);
      logs.push({
        timestamp: new Date().toISOString(),
        sheetName: sheetName,
        targetSheet: targetSheet,
        outputOption: replaced ? 'replace' : 'new_sheet',
        records: records,
        processedColumns: rules.length,
        rules: rules.map(rule => ({ column: rule.columnName, method: rule.method }))
      });
      logs = logs.slice(-MAX_LOG_ENTRIES);
      let json = JSON.stringify(logs);
      while (logs.length > 1 && byteLength_(json) > MAX_PROPERTY_BYTES) {
        logs = logs.slice(1);
        json = JSON.stringify(logs);
      }
      properties.setProperty(LOGS_PROPERTY, json);
    });
  } catch (error) {
    console.error('Error saving log:', error);
  }
}

/**
 * Gets anonymization audit logs, most recent first, with dates in the spreadsheet's time zone
 */
function getAuditLogs() {
  const timeZone = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  return parseJson_(PropertiesService.getDocumentProperties().getProperty(LOGS_PROPERTY), [])
    .reverse()
    .map(log => ({
      timestamp: formatDate_(log.timestamp, timeZone),
      sheetName: String(log.sheetName || ''),
      targetSheet: String(log.targetSheet || ''),
      outputOption: log.outputOption === 'replace' ? 'replace' : 'new_sheet',
      records: Number(log.records) || 0,
      processedColumns: Number(log.processedColumns) || 0,
      rules: (log.rules || []).map(rule => ({ column: String(rule.column || ''), method: String(rule.method || '') }))
    }));
}

/**
 * The sheet the sidebar analyzed, found by its ID (or name). Creating the output sheet makes it the
 * active sheet, so the sidebar passes the analyzed sheet to keep working on the original data.
 */
function sourceSheet_(ref) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheetId = ref && typeof ref === 'object' ? ref.sheetId : undefined;
  const sheetName = ref && typeof ref === 'object' ? ref.sheetName : ref;
  if (sheetId !== undefined && sheetId !== null && sheetId !== '') {
    const sheet = spreadsheet.getSheets().filter(s => s.getSheetId() === Number(sheetId))[0];
    if (!sheet) throw new Error(`The sheet that was analyzed${sheetName ? ` ("${sheetName}")` : ''} no longer exists. Click Analyze Current Sheet again.`);
    return sheet;
  }
  if (!sheetName) return spreadsheet.getActiveSheet();
  const sheet = spreadsheet.getSheetByName(String(sheetName));
  if (!sheet) throw new Error(`The sheet "${sheetName}" was not found. It may have been renamed or deleted; click Analyze Current Sheet again.`);
  return sheet;
}

function readSheet_(sheet) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 1 || lastColumn < 1) {
    throw new Error(`The sheet "${sheet.getName()}" is empty. Open the sheet with your data (first row = column headers) and try again.`);
  }
  const range = sheet.getRange(1, 1, lastRow, lastColumn);
  const values = range.getValues();
  const displays = range.getDisplayValues();
  const headers = displays[0].map((header, i) => cleanText_(header) || `Column ${columnToLetter_(i + 1)}`);
  return { values: values, displays: displays, headers: headers };
}

/** The text a value is hashed or numbered by: dates in the spreadsheet's time zone, trimmed. */
function canonicalText_(value, timeZone, ignoreCase) {
  let text;
  if (isDate_(value)) text = Utilities.formatDate(value, timeZone, "yyyy-MM-dd'T'HH:mm:ss");
  else if (typeof value === 'boolean') text = value ? 'TRUE' : 'FALSE';
  else text = String(value);
  text = text.trim();
  return ignoreCase ? text.toLowerCase() : text;
}

/**
 * Text that Sheets would turn into a number, date, boolean or formula (007, 1/2, TRUE, =1+1) is
 * written with a leading apostrophe so it stays exactly as it was.
 */
function asCellValue_(value) {
  if (typeof value !== 'string' || value === '') return value;
  const plainWords = /^[A-Za-zÀ-￿][^0-9]*$/.test(value) && !/^(true|false)$/i.test(value);
  return plainWords ? value : "'" + value;
}

function uniqueSheetName_(spreadsheet, base) {
  const trimmed = base.length > 90 ? base.slice(0, 90) : base;
  let name = trimmed;
  for (let n = 2; spreadsheet.getSheetByName(name); n++) name = `${trimmed} ${n}`;
  return name;
}

function parseNumber_(value) {
  if (typeof value === 'number') return isFinite(value) ? value : NaN;
  if (typeof value !== 'string') return NaN;
  const text = value.trim().replace(/,/g, '');
  return /^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(text) ? Number(text) : NaN;
}

function isBlank_(value) {
  return value === '' || value === null || value === undefined;
}

function isDate_(value) {
  return Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime());
}

function formatDate_(iso, timeZone) {
  const date = new Date(iso);
  return isNaN(date.getTime()) ? '' : Utilities.formatDate(date, timeZone, 'MMM d, yyyy h:mm a');
}

function parseJson_(text, fallback) {
  try {
    const value = text ? JSON.parse(text) : fallback;
    return value === null || value === undefined ? fallback : value;
  } catch (error) {
    return fallback;
  }
}

function columnToLetter_(column) {
  let letters = '';
  let n = column;
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function cleanText_(value) {
  return String(value === null || value === undefined ? '' : value).trim();
}

function byteLength_(text) {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0);
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

function withDocumentLock_(callback) {
  const lock = LockService.getDocumentLock();
  if (!lock) return callback();
  if (!lock.tryLock(20000)) throw new Error('AnonFlow is busy. Please try again in a moment.');
  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}

function errorMessage_(error) {
  return error && error.message ? error.message : String(error);
}

/**
 * Runs once, the moment the add-on is installed.
 *
 * Without this the menu only appears the next time the file is opened, so a
 * new user installs the add-on, looks at an unchanged spreadsheet, and
 * reasonably concludes it is broken. onOpen builds the same menu, so this
 * simply runs it now.
 */
function onInstall(e) {
  onOpen(e);
}
