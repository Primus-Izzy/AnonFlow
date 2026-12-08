// Browser test of AnonFlow's main flows in a 300 px sidebar: automatic analysis, suggested rules,
// preview and a new output sheet; "Replace data" through its confirmation (nothing changes before
// "Yes", a row added after the confirmation makes the server refuse, Cancel changes nothing); and
// templates (apply a predefined one, save, re-apply and delete your own) and Help.
// google.script.run is wired to the real server code (tools/gas-mock).
//
// Requires Playwright with Chromium: npx playwright install chromium
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';
import { loadPlaywright, bridgeScript } from '../tools/ui-harness.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const pw = loadPlaywright();
const XSS_HEADER = 'Email <img src=x onerror="window.__xss=1">';

function runtime() {
  const rt = createAddonRuntime(SRC, {
    spreadsheet: {
      name: 'Clients',
      sheets: {
        Clients: [
          ['Name', XSS_HEADER, 'Phone', 'Age', 'Plan'],
          ['Alice Johnson', 'alice@example.com', '(555) 123-4567', 34, 'Pro'],
          ['Bob Smith', 'bob@example.com', '555-987-6543', 25, 'Free'],
          ['Carol White', 'carol@example.com', '+1 555 222 3333', 51, 'Pro'],
        ],
      },
    },
  });
  rt.open('FULL');
  return rt;
}

async function openSidebar(browser, rt, { height = 900, dialogs = null } = {}) {
  rt.call('showSidebar');
  const page = await browser.newPage({ viewport: { width: 300, height } });
  const errors = [];
  page.on('pageerror', e => errors.push(`page error: ${e.message}`));
  page.on('console', m => m.type() === 'error' && errors.push(`console.error: ${m.text()}`));
  page.on('dialog', dialog => {
    if (dialogs) {
      dialogs.push(dialog.message());
      dialog.accept();
    } else {
      errors.push(`unexpected browser dialog: ${dialog.message()}`);
      dialog.dismiss();
    }
  });
  // Nothing may be loaded from the internet: every request except the page itself fails the test.
  await page.route('**/*', route => {
    const url = route.request().url();
    if (!/^(data|blob|about):/.test(url)) errors.push(`external request: ${url}`);
    return route.abort();
  });
  await page.exposeBinding('__gasCall', async (_source, name, argsJson) => {
    try {
      const value = rt.callFromClient(name, ...JSON.parse(argsJson));
      for (const p of rt.state.clientProblems.splice(0)) errors.push(`unsendable: ${p.problems.join('; ')}`);
      return JSON.stringify({ ok: true, value: value === undefined ? null : value });
    } catch (e) {
      return JSON.stringify({ ok: false, error: e.message });
    }
  });
  await page.exposeBinding('__gasHost', async () => {});
  const bridge = `<script>${bridgeScript(rt.functionNames().filter(n => !n.endsWith('_')))}</script>`;
  await page.setContent(rt.lastUi().html.replace(/<head[^>]*>/i, m => m + bridge), { waitUntil: 'load' });
  return { page, errors };
}

const fullyInView = (page, selector) => page.$eval(selector, el => {
  const box = el.getBoundingClientRect();
  return box.height > 0 && box.top >= 0 && box.bottom <= window.innerHeight;
});
const noHorizontalScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const setCell = (rt, a1, value) => rt.eval(`SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Clients').getRange('${a1}').setValue(${JSON.stringify(value)})`);
const messageText = page => page.textContent('#status-message');

test('analysis on open, suggested rules, preview and a new sheet; headers are shown as text', { skip: !pw && 'playwright is not installed', timeout: 120000 }, async () => {
  const rt = runtime();
  const before = rt.values('Clients');
  const browser = await pw.chromium.launch();
  try {
    const { page, errors } = await openSidebar(browser, rt);
    await page.waitForSelector('#sheet-info:not(.hidden)');
    assert.equal(await page.textContent('#sheet-name'), 'Clients');
    assert.equal(await page.textContent('#sheet-rows'), '3');
    assert.match(await page.textContent('#columns-list'), /Email <img src=x onerror="window.__xss=1">/);
    assert.equal(await page.evaluate(() => window.__xss), undefined, 'the header is not run as HTML');

    await page.click('#suggest-btn');
    await page.waitForSelector('#rules-tab.active .rule-card');
    assert.equal(await page.locator('.rule-card').count(), 3);
    assert.deepEqual(await page.$$eval('.rule-card select[id^="method-"]', s => s.map(x => x.value)), ['hash', 'mask', 'partial_mask']);
    assert.match(await messageText(page), /Added 3 suggested rules/);
    assert.match(await page.textContent('#rule-1'), /SHA-256 \(salted\)/);
    assert.match(await page.textContent('#rule-1'), /random per-document key/, 'the owner\'s explanation of the salt');

    await page.click('#preview-btn-1');
    await page.waitForSelector('#preview-1 .preview-row');
    const preview = await page.$$eval('#preview-1 .anonymized', s => s.map(x => x.textContent));
    assert.equal(preview.length, 3);
    assert.ok(preview.every(code => /^[0-9a-f]{64}$/.test(code)));

    await page.click('#anonymize-btn');
    await page.waitForSelector('#status-message .success');
    assert.match(await messageText(page), /Saved to the new sheet "Clients \(anonymized\)"/);
    assert.deepEqual(rt.sheetNames(), ['Clients', 'Clients (anonymized)']);
    assert.deepEqual(rt.values('Clients'), before, 'the original sheet is unchanged');
    const output = rt.values('Clients (anonymized)');
    assert.deepEqual(output.slice(1).map(r => r[0]), preview, 'the new sheet holds what the preview showed');
    assert.deepEqual(output.slice(1).map(r => r[4]), ['Pro', 'Free', 'Pro'], 'columns without a rule are copied');
    await page.waitForSelector('#audit-tab.active .log-item');
    assert.match(await page.textContent('#audit-logs'), /3 rows, 3 columns · new sheet "Clients \(anonymized\)"/);

    // The output sheet is now active and the original gets renamed: the sidebar keeps working on the
    // analyzed sheet, found by its ID.
    rt.eval("SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Clients').setName('Clients 2025')");
    await page.click('.tab[data-tab="rules"]');
    await page.click('#preview-btn-1');
    await page.waitForSelector('#preview-1 .preview-row');
    assert.deepEqual(await page.$$eval('#preview-1 .original', s => s.map(x => x.textContent)), ['Alice Johnson', 'Bob Smith', 'Carol White']);
    await page.click('#anonymize-btn');
    await page.waitForFunction(() => /Clients 2025 \(anonymized\)/.test(document.getElementById('status-message').textContent));
    assert.deepEqual(rt.sheetNames(), ['Clients 2025', 'Clients (anonymized)', 'Clients 2025 (anonymized)']);

    assert.ok(await noHorizontalScroll(page), 'no horizontal scrolling at 300 px');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('"Replace data" changes nothing until "Yes", and the server refuses when a row was added meanwhile', { skip: !pw && 'playwright is not installed', timeout: 120000 }, async () => {
  const rt = runtime();
  const browser = await pw.chromium.launch();
  try {
    // A short sidebar, so that the confirmation starts below the visible part.
    const { page, errors } = await openSidebar(browser, rt, { height: 600 });
    await page.waitForSelector('#sheet-info:not(.hidden)');
    await page.click('.tab[data-tab="rules"]');
    await page.click('#add-rule-btn');
    await page.selectOption('#column-1', '2');
    await page.selectOption('#method-1', 'partial_mask');
    await page.fill('#keep-start-1', '0');
    await page.dispatchEvent('#keep-start-1', 'change');
    await page.click('.output-option[data-option="replace"]');

    const original = rt.values('Clients');
    await page.click('#anonymize-btn');
    await page.waitForSelector('#replace-confirm:not(.hidden)');
    assert.ok(await fullyInView(page, '#replace-confirm'), 'the confirmation is scrolled into view');
    assert.match(await page.textContent('#replace-confirm-message'), /Replace the original values in 1 column of "Clients", rows 2 to 4 \(3 rows\)\?.*Version history/);
    assert.deepEqual(await page.$$eval('#replace-confirm-columns li', li => li.map(x => x.textContent)), ['Phone (column C): Partial mask']);
    assert.deepEqual(rt.values('Clients'), original, 'nothing changed before the confirmation');

    // A collaborator adds a row before the user clicks "Yes": the server refuses.
    setCell(rt, 'A5', 'Dan Brown');
    setCell(rt, 'C5', '555.444.1111');
    const withNewRow = rt.values('Clients');
    await page.click('#replace-confirm-yes');
    await page.waitForSelector('#status-message .error');
    assert.match(await messageText(page), /"Clients" or the rules changed after you confirmed \(the sheet now has 4 data rows\)\. Nothing was changed/);
    assert.ok(await fullyInView(page, '#status-message .error'), 'the error is visible');
    assert.deepEqual(rt.values('Clients'), withNewRow, 'nothing was replaced');

    // Changing a rule while a confirmation is open cancels it.
    await page.click('#anonymize-btn');
    await page.waitForSelector('#replace-confirm:not(.hidden)');
    await page.fill('#keep-end-1', '3');
    await page.dispatchEvent('#keep-end-1', 'change');
    assert.equal(await page.isHidden('#replace-confirm'), true);
    await page.fill('#keep-end-1', '4');
    await page.dispatchEvent('#keep-end-1', 'change');

    // Cancel changes nothing.
    await page.click('#anonymize-btn');
    await page.waitForSelector('#replace-confirm:not(.hidden)');
    await page.click('#replace-confirm-cancel');
    assert.match(await messageText(page), /Cancelled\. Nothing was changed\./);
    assert.deepEqual(rt.values('Clients'), withNewRow);

    // Confirm again: now the 4 rows are replaced, and only the Phone column.
    await page.click('#anonymize-btn');
    await page.waitForSelector('#replace-confirm:not(.hidden)');
    assert.match(await page.textContent('#replace-confirm-message'), /rows 2 to 5 \(4 rows\)/);
    await page.click('#replace-confirm-yes');
    await page.waitForSelector('#status-message .success');
    assert.match(await messageText(page), /The original values in "Clients" were replaced/);
    const replaced = rt.values('Clients');
    assert.deepEqual(replaced.slice(1).map(r => r[2]), ['**********4567', '********6543', '***********3333', '********1111']);
    replaced.forEach((row, r) => row.forEach((value, c) => c === 2 || assert.deepEqual(value, withNewRow[r][c])));
    assert.deepEqual(rt.sheetNames(), ['Clients']);
    assert.ok(await noHorizontalScroll(page));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('templates: apply the PII template, save, re-apply and delete your own; Help opens', { skip: !pw && 'playwright is not installed', timeout: 120000 }, async () => {
  const rt = runtime();
  const browser = await pw.chromium.launch();
  const dialogs = [];
  try {
    const { page, errors } = await openSidebar(browser, rt, { dialogs });
    await page.waitForSelector('#sheet-info:not(.hidden)');
    await page.click('.tab[data-tab="templates"]');
    await page.waitForSelector('button[data-template="pii"]');
    assert.deepEqual(await page.$$eval('#predefined-templates .template-name', s => s.map(x => x.textContent)), ['PII Data Template', 'Financial Data Template', 'Research Data Template']);
    await page.click('button[data-template="pii"]');
    await page.waitForSelector('#rules-tab.active .rule-card');
    assert.deepEqual(await page.$$eval('.rule-card select[id^="column-"]', s => s.map(x => x.options[x.selectedIndex].textContent)),
      ['Name (text)', `${XSS_HEADER} (email)`, 'Phone (phone)', 'Age (number)']);
    assert.equal(await page.inputValue('#categories-4'), '18-25: 18-25\n26-35: 26-35\n36-50: 36-50\n51-100: 50+');
    assert.equal(await page.inputValue('#keep-start-3'), '2');
    assert.match(await messageText(page), /Applied "PII Data Template": 4 rules/);
    assert.deepEqual(dialogs, [], 'no question when there were no rules to replace');

    // Save the rules as a template of your own.
    await page.click('.tab[data-tab="templates"]');
    await page.click('button:has-text("Save Current Rules")');
    await page.fill('#template-name', 'Client export (example)');
    await page.fill('#template-description', 'Monthly <b>export</b>');
    await page.click('#save-template-btn');
    await page.waitForSelector('#user-templates .template-item');
    assert.match(await page.textContent('#user-templates'), /Client export \(example\)Monthly <b>export<\/b>4 rules · saved /);
    assert.equal(await page.isHidden('#save-template-modal'), true);

    // Re-apply it (the current rules are replaced after a question) and delete it.
    await page.click('#user-templates button:has-text("Apply")');
    await page.waitForFunction(() => /Applied "Client export \(example\)"/.test(document.getElementById('status-message').textContent));
    assert.deepEqual(dialogs, ['Replace your current rules with this template?']);
    assert.equal(await page.locator('.rule-card').count(), 4);
    await page.click('.tab[data-tab="templates"]');
    await page.click('#user-templates button:has-text("Delete")');
    await page.waitForSelector('#user-templates .empty');
    assert.deepEqual(dialogs, ['Replace your current rules with this template?', 'Delete this template?']);
    assert.equal([...rt.state.properties.user.keys()].filter(k => k.startsWith('ANONFLOW_TEMPLATE_')).length, 0);

    await page.click('#help-link');
    await page.waitForFunction(() => true);
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal(rt.lastUi().type, 'modal');
    assert.equal(rt.lastUi().title, 'AnonFlow 1.1.0: help and about');
    assert.ok(await noHorizontalScroll(page));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
