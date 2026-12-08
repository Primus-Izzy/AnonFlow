/**
 * AnonFlow - Data Anonymization for Google Sheets
 * Helps users anonymize sensitive data while maintaining data utility for analysis
 */

/**
 * Creates the add-on menu when the spreadsheet opens
 */
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createAddonMenu()
    .addItem('Open Anonymization Panel', 'showSidebar')
    .addSeparator()
    .addItem('About AnonFlow', 'showAbout')
    .addToUi();
}

/**
 * Shows the main sidebar interface
 */
function showSidebar() {
  const html = HtmlService.createHtmlOutputFromFile('Sidebar')
    .setTitle('AnonFlow - Data Anonymization')
    .setWidth(350);
  SpreadsheetApp.getUi().showSidebar(html);
}

/**
 * Shows information about the add-on
 */
function showAbout() {
  const ui = SpreadsheetApp.getUi();
  ui.alert('AnonFlow',
    'AnonFlow v1.0\n\n' +
    'A powerful tool for anonymizing sensitive data in Google Sheets.\n\n' +
    'Features:\n' +
    '• Data scrambling and shuffling\n' +
    '• Hash-based anonymization\n' +
    '• Data masking and redaction\n' +
    '• Categorical anonymization\n' +
    '• Template-based rules\n\n' +
    'Author: Isreal Oyarinde',
    ui.ButtonSet.OK);
}

/**
 * Gets information about the current sheet
 */
function getSheetInfo() {
  try {
    const sheet = SpreadsheetApp.getActiveSheet();
    const range = sheet.getDataRange();
    
    if (range.getNumRows() === 0) {
      return { error: 'No data found in the current sheet.' };
    }
    
    const values = range.getValues();
    const headers = values[0] || [];
    const numRows = range.getNumRows();
    const numCols = range.getNumColumns();
    
    // Analyze column types
    const columnInfo = headers.map((header, index) => {
      const colData = values.slice(1).map(row => row[index]).filter(val => val !== '');
      const dataType = analyzeColumnType(colData);
      const sampleValues = colData.slice(0, 3);
      
      return {
        name: header || `Column ${index + 1}`,
        index: index,
        type: dataType,
        samples: sampleValues,
        count: colData.length
      };
    });
    
    return {
      sheetName: sheet.getName(),
      numRows: numRows,
      numCols: numCols,
      headers: headers,
      columnInfo: columnInfo
    };
    
  } catch (error) {
    console.error('Error getting sheet info:', error);
    return { error: 'Error analyzing sheet: ' + error.toString() };
  }
}

/**
 * Analyzes the type of data in a column
 */
function analyzeColumnType(data) {
  if (data.length === 0) return 'empty';
  
  const sample = data.slice(0, 10);
  let emailCount = 0;
  let numberCount = 0;
  let textCount = 0;
  let dateCount = 0;
  
  sample.forEach(value => {
    if (typeof value === 'string') {
      if (value.includes('@') && value.includes('.')) emailCount++;
      else if (!isNaN(Date.parse(value))) dateCount++;
      else textCount++;
    } else if (typeof value === 'number') {
      numberCount++;
    } else if (value instanceof Date) {
      dateCount++;
    } else {
      textCount++;
    }
  });
  
  const total = sample.length;
  if (emailCount / total > 0.7) return 'email';
  if (numberCount / total > 0.7) return 'number';
  if (dateCount / total > 0.7) return 'date';
  return 'text';
}

/**
 * Applies anonymization to selected data
 */
function anonymizeData(config) {
  try {
    const sheet = SpreadsheetApp.getActiveSheet();
    const range = sheet.getDataRange();
    const values = range.getValues();
    
    if (values.length === 0) {
      return { success: false, error: 'No data to anonymize.' };
    }
    
    // Create anonymized copy
    const anonymizedValues = JSON.parse(JSON.stringify(values));
    let processedColumns = 0;
    
    // Apply anonymization rules
    config.rules.forEach(rule => {
      if (rule.enabled && rule.columnIndex >= 0) {
        const columnData = values.map(row => row[rule.columnIndex]);
        const anonymizedColumn = applyAnonymizationRule(columnData, rule);
        
        // Update the anonymized values
        anonymizedColumn.forEach((value, rowIndex) => {
          anonymizedValues[rowIndex][rule.columnIndex] = value;
        });
        
        processedColumns++;
      }
    });
    
    // Create new sheet or update existing
    let targetSheet;
    if (config.outputOption === 'new_sheet') {
      const newSheetName = `${sheet.getName()}_Anonymized_${new Date().getTime()}`;
      targetSheet = SpreadsheetApp.getActiveSpreadsheet().insertSheet(newSheetName);
    } else {
      targetSheet = sheet;
    }
    
    // Write anonymized data
    if (config.outputOption === 'new_sheet') {
      const targetRange = targetSheet.getRange(1, 1, anonymizedValues.length, anonymizedValues[0].length);
      targetRange.setValues(anonymizedValues);
      
      // Format header row
      if (anonymizedValues.length > 0) {
        const headerRange = targetSheet.getRange(1, 1, 1, anonymizedValues[0].length);
        headerRange.setFontWeight('bold');
        headerRange.setBackground('#f0f0f0');
      }
    } else {
      // Update only specific columns
      config.rules.forEach(rule => {
        if (rule.enabled && rule.columnIndex >= 0) {
          const columnRange = targetSheet.getRange(1, rule.columnIndex + 1, anonymizedValues.length, 1);
          const columnValues = anonymizedValues.map(row => [row[rule.columnIndex]]);
          columnRange.setValues(columnValues);
        }
      });
    }
    
    // Save anonymization log
    saveAnonymizationLog(config, processedColumns);
    
    return { 
      success: true, 
      processedColumns: processedColumns,
      targetSheet: targetSheet.getName(),
      recordsProcessed: anonymizedValues.length - 1 // Subtract header row
    };
    
  } catch (error) {
    console.error('Error during anonymization:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Applies a specific anonymization rule to column data
 */
function applyAnonymizationRule(columnData, rule) {
  const result = [...columnData];
  const dataToProcess = result.slice(1); // Skip header
  
  switch (rule.method) {
    case 'scramble':
      const scrambled = scrambleArray([...dataToProcess]);
      scrambled.forEach((value, index) => {
        result[index + 1] = value;
      });
      break;
      
    case 'hash':
      dataToProcess.forEach((value, index) => {
        if (value !== '') {
          result[index + 1] = hashValue(value.toString(), rule.hashType || 'sha256');
        }
      });
      break;
      
    case 'mask':
      dataToProcess.forEach((value, index) => {
        if (value !== '') {
          result[index + 1] = maskValue(value.toString(), rule.maskPattern || '****');
        }
      });
      break;
      
    case 'categorize':
      dataToProcess.forEach((value, index) => {
        if (value !== '') {
          result[index + 1] = categorizeValue(value, rule.categories || []);
        }
      });
      break;
      
    case 'replace':
      dataToProcess.forEach((value, index) => {
        if (value !== '') {
          result[index + 1] = rule.replacement || 'ANONYMIZED';
        }
      });
      break;
      
    case 'partial_mask':
      dataToProcess.forEach((value, index) => {
        if (value !== '') {
          result[index + 1] = partialMask(value.toString(), rule.keepStart || 2, rule.keepEnd || 2);
        }
      });
      break;
  }
  
  return result;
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
    salt = Utilities.getUuid() + Utilities.getUuid();
    properties.setProperty(ANONFLOW_SALT_PROPERTY, salt);
  }

  return salt;
}

/**
 * Hashes a value with the document salt. SHA-256 unless MD5 is explicitly
 * requested by an older saved rule.
 */
function hashValue(value, type) {
  const bytes = Utilities.computeDigest(
    type === 'md5' ? Utilities.DigestAlgorithm.MD5 : Utilities.DigestAlgorithm.SHA_256,
    getDocumentSalt_() + '|' + value,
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
 * Masks a value with a pattern
 */
function maskValue(value, pattern) {
  if (value.length <= 4) return pattern;
  
  if (value.includes('@')) {
    // Email masking
    const parts = value.split('@');
    const localMasked = parts[0].substring(0, 2) + '****' + parts[0].substring(parts[0].length - 1);
    return localMasked + '@' + parts[1];
  }
  
  if (/^\d+$/.test(value)) {
    // Number masking (e.g., phone, credit card)
    return value.substring(0, 2) + pattern + value.substring(value.length - 2);
  }
  
  // Default text masking
  return value.substring(0, 2) + pattern + value.substring(value.length - 2);
}

/**
 * Partial masking keeping start and end characters
 */
function partialMask(value, keepStart, keepEnd) {
  if (value.length <= keepStart + keepEnd) {
    return '*'.repeat(value.length);
  }
  
  const start = value.substring(0, keepStart);
  const end = value.substring(value.length - keepEnd);
  const middle = '*'.repeat(Math.max(4, value.length - keepStart - keepEnd));
  
  return start + middle + end;
}

/**
 * Categorizes a value based on predefined categories
 */
function categorizeValue(value, categories) {
  if (categories.length === 0) return 'Category A';
  
  if (typeof value === 'number') {
    // Numeric categorization
    for (let cat of categories) {
      if (cat.min !== undefined && cat.max !== undefined) {
        if (value >= cat.min && value <= cat.max) {
          return cat.label;
        }
      }
    }
    return 'Other';
  }
  
  // Text categorization must be deterministic: a random pick would send the
  // same input to different categories on every cell, destroying data utility.
  const index = stableBucketFor_(value.toString(), categories.length);
  return categories[index].label || `Category ${index + 1}`;
}

/**
 * Gets predefined anonymization templates
 */
function getAnonymizationTemplates() {
  const templates = [
    {
      name: 'PII Data Template',
      description: 'Common template for personally identifiable information',
      rules: [
        { method: 'hash', hashType: 'sha256', description: 'Hash names and IDs' },
        { method: 'mask', description: 'Mask email addresses' },
        { method: 'partial_mask', keepStart: 2, keepEnd: 2, description: 'Partial mask phone numbers' },
        { method: 'categorize', categories: [
          { min: 18, max: 25, label: '18-25' },
          { min: 26, max: 35, label: '26-35' },
          { min: 36, max: 50, label: '36-50' },
          { min: 51, max: 100, label: '50+' }
        ], description: 'Categorize ages' }
      ]
    },
    {
      name: 'Financial Data Template',
      description: 'Template for financial and sensitive numeric data',
      rules: [
        { method: 'hash', hashType: 'sha256', description: 'Hash account numbers' },
        { method: 'partial_mask', keepStart: 4, keepEnd: 4, description: 'Mask card numbers' },
        { method: 'categorize', categories: [
          { min: 0, max: 1000, label: 'Low' },
          { min: 1001, max: 10000, label: 'Medium' },
          { min: 10001, max: 100000, label: 'High' }
        ], description: 'Categorize amounts' }
      ]
    },
    {
      name: 'Research Data Template',
      description: 'Template for research and survey data',
      rules: [
        { method: 'scramble', description: 'Scramble participant IDs' },
        { method: 'replace', replacement: 'PARTICIPANT', description: 'Replace names' },
        { method: 'categorize', description: 'Categorize responses' }
      ]
    }
  ];
  
  return templates;
}

/**
 * Saves anonymization rule as template
 */
function saveAnonymizationTemplate(template) {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const templates = JSON.parse(properties.getProperty('ANONFLOW_TEMPLATES') || '[]');
    
    template.id = new Date().getTime().toString();
    template.created = new Date().toISOString();
    
    templates.push(template);
    properties.setProperty('ANONFLOW_TEMPLATES', JSON.stringify(templates));
    
    return { success: true, templateId: template.id };
  } catch (error) {
    console.error('Error saving template:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Gets user-saved templates
 */
function getUserTemplates() {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const templates = JSON.parse(properties.getProperty('ANONFLOW_TEMPLATES') || '[]');
    return templates;
  } catch (error) {
    console.error('Error getting templates:', error);
    return [];
  }
}

/**
 * Deletes a user template
 */
function deleteTemplate(templateId) {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const templates = JSON.parse(properties.getProperty('ANONFLOW_TEMPLATES') || '[]');
    const filtered = templates.filter(t => t.id !== templateId);
    
    properties.setProperty('ANONFLOW_TEMPLATES', JSON.stringify(filtered));
    return { success: true };
  } catch (error) {
    console.error('Error deleting template:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Saves anonymization log for audit purposes
 */
function saveAnonymizationLog(config, processedColumns) {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const logs = JSON.parse(properties.getProperty('ANONFLOW_LOGS') || '[]');
    
    const logEntry = {
      timestamp: new Date().toISOString(),
      sheetName: SpreadsheetApp.getActiveSheet().getName(),
      processedColumns: processedColumns,
      outputOption: config.outputOption,
      rules: config.rules.filter(r => r.enabled).map(r => ({
        column: r.columnName,
        method: r.method,
        description: r.description
      }))
    };
    
    logs.push(logEntry);
    
    // Keep only last 100 logs
    if (logs.length > 100) {
      logs.splice(0, logs.length - 100);
    }
    
    properties.setProperty('ANONFLOW_LOGS', JSON.stringify(logs));
  } catch (error) {
    console.error('Error saving log:', error);
  }
}

/**
 * Gets anonymization audit logs
 */
function getAuditLogs() {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const logs = JSON.parse(properties.getProperty('ANONFLOW_LOGS') || '[]');
    return logs.reverse(); // Most recent first
  } catch (error) {
    console.error('Error getting logs:', error);
    return [];
  }
}

/**
 * Validates anonymization configuration
 */
function validateConfig(config) {
  const errors = [];
  
  if (!config.rules || config.rules.length === 0) {
    errors.push('At least one anonymization rule must be configured.');
  }
  
  const enabledRules = config.rules.filter(r => r.enabled);
  if (enabledRules.length === 0) {
    errors.push('At least one rule must be enabled.');
  }
  
  enabledRules.forEach((rule, index) => {
    if (rule.columnIndex < 0) {
      errors.push(`Rule ${index + 1}: Invalid column selection.`);
    }
    
    if (!rule.method) {
      errors.push(`Rule ${index + 1}: Anonymization method must be selected.`);
    }
    
    if (rule.method === 'categorize' && (!rule.categories || rule.categories.length === 0)) {
      errors.push(`Rule ${index + 1}: Categories must be defined for categorization.`);
    }
  });
  
  return errors;
}

/**
 * Generates anonymization preview for a column
 */
function previewAnonymization(columnIndex, method, options = {}) {
  try {
    const sheet = SpreadsheetApp.getActiveSheet();
    const range = sheet.getDataRange();
    const values = range.getValues();
    
    if (columnIndex < 0 || columnIndex >= values[0].length) {
      return { error: 'Invalid column index.' };
    }
    
    const columnData = values.map(row => row[columnIndex]);
    const sampleData = columnData.slice(1, 6); // Take first 5 data rows
    
    const rule = {
      method: method,
      ...options
    };
    
    const preview = sampleData.map(value => {
      if (value === '') return '';
      
      switch (method) {
        case 'hash':
          return hashValue(value.toString(), options.hashType || 'sha256');
        case 'mask':
          return maskValue(value.toString(), options.maskPattern || '****');
        case 'partial_mask':
          return partialMask(value.toString(), options.keepStart || 2, options.keepEnd || 2);
        case 'replace':
          return options.replacement || 'ANONYMIZED';
        case 'scramble':
          return '[SCRAMBLED]';
        case 'categorize':
          return categorizeValue(value, options.categories || []);
        default:
          return value;
      }
    });
    
    return {
      original: sampleData,
      anonymized: preview
    };
    
  } catch (error) {
    console.error('Error generating preview:', error);
    return { error: error.toString() };
  }
}

/**
 * Include function for HTML templating
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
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
