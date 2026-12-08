# AnonFlow

**Anonymize or pseudonymize personal data in Google Sheets before you share or analyze it: hash, mask, scramble, replace or group values column by column.**

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy) ·
Repository: <https://github.com/Primus-Izzy/AnonFlow> ·
Website: <https://primus-izzy.github.io/AnonFlow/>

AnonFlow is a Google Sheets editor add-on. It analyzes the columns of a sheet, lets you choose a
method per column, previews the result and writes the anonymized data to a new sheet (or, after you
confirm exactly what changes, replaces the original values).

## Features

- **Column analysis**: detects emails, phone numbers, numbers, dates and text as soon as the panel
  opens, shows samples and suggests a method for columns that look personal (emails, phone numbers,
  names, IDs).
- **Six methods**, each with a preview that uses exactly the same code as the real run:
  - **Hash**: a SHA-256 code per value, salted (see below). The same value always gets the same
    code, so you can still count and join. Spaces around a value are ignored, and upper/lower
    case too unless you switch that off. Use your own salt to get the same codes in other
    spreadsheets.
  - **Mask**: `a****@example.com`, `Jo****on`; short values are fully masked.
  - **Partial mask**: keep N characters at the start and/or end, e.g. `************1234`.
  - **Scramble**: shuffles a column's values between rows.
  - **Replace**: fixed text, or numbered labels per distinct value (`Participant 1`, `Participant 2`, ...).
  - **Categorize**: number ranges (`18-25: Young adult`), text groups (`Management: CEO, CTO`) and
    plain labels (`Group A`) over which other text is spread, the same text always getting the
    same label.
- **Output**: a new sheet (the default; the original stays untouched and the other columns keep
  their values, dates and number formats), or replace the original values. Before replacing,
  AnonFlow lists the sheet, the columns with their methods and the rows that will be overwritten,
  and changes nothing until you click **Yes, Replace Values**; if the sheet or the rules changed in
  the meantime (for example a collaborator added a row), it refuses and asks you to confirm again.
- **Safe by construction**: an existing sheet is never cleared or overwritten (output goes to
  `<sheet> (anonymized)`, numbered if that name is taken); every rule is checked against the current
  column header, so a column that was moved since the analysis is never anonymized by mistake;
  values that look like formulas are written as text.
- **Templates**: predefined templates for PII, financial and research data fill in rules for
  matching columns; save your own rule sets (stored in your Google account, available in all your
  spreadsheets).
- **History**: the Audit tab lists past runs (when, which sheet, where the output went, which
  columns and methods), never the data itself.
- **Help** dialog that explains each method and what can be undone.

## Hashing and categorization behaviour

**Hashing is salted per spreadsheet.** The first time AnonFlow hashes values in a spreadsheet it
generates a random salt and stores it in that spreadsheet's add-on settings (document properties).
Every hash in that spreadsheet is `SHA-256(salt + "|" + value)`. An unsalted digest of an email
address or phone number can be reversed by hashing likely values or with lookup tables, which would
make "hashed" data no safer than the original for exactly the fields people most want to protect.

- The same input always gives the same code **within one spreadsheet**, so joins and counts still
  work, across runs.
- The same input gives a **different** code in another spreadsheet, which has its own salt. To get
  matching codes in several spreadsheets, choose **My own salt** and enter the same secret phrase.
- Codes from version 1.0 (unsalted MD5) do not match codes made now; re-run the anonymization on
  any data that must line up. MD5 is not offered for new rules; a rule from an older template that
  uses MD5 keeps working, salted.

**Categorization is deterministic.** Numbers (including numbers stored as text) get the first range
that contains them, text gets the group that lists it, and other text is spread over the plain
labels by hashing it with the spreadsheet's salt, so identical inputs always land in the same
category. Anything else gets the "anything else" label (`Other` by default).

## What can and cannot be reversed

| Method | Same input, same output? | Reversible? |
|---|---|---|
| Hash, secret salt of the spreadsheet (default) | Yes, within the spreadsheet | No. The code cannot be turned back into the value, and without the secret salt nobody can test guesses. People who use AnonFlow in the same spreadsheet can hash a guess and compare, so this is **pseudonymization**, not anonymization. |
| Hash, your own salt | Yes, wherever the same salt is used | Not from the code alone; anyone who knows the salt can test guesses. Keep it secret. |
| Mask / Partial mask | Different values can produce the same mask | The hidden characters are not stored and cannot be recovered; the characters that are kept (first letters, last digits, email domain) stay readable. |
| Scramble | Values unchanged | AnonFlow does not store the original order, so it cannot undo it, but **the real values remain** in the column; scrambling only breaks the link to the rest of each row. It uses `Math.random`, which is fine for shuffling but is not a cryptographic random source. |
| Replace (fixed text) | All values become the same | No. |
| Replace (numbered) | Yes within one run; another run numbers differently | No mapping is kept. |
| Categorize | Yes | Only the category remains. |

Also keep in mind:

- With **New sheet**, the original data is still in the spreadsheet; with **Replace data**, it can
  be restored from **File > Version history**. Anyone you share the spreadsheet with can see both.
  To share only the anonymized data, right-click the anonymized tab, choose **Copy to > New
  spreadsheet** and share that file.
- Columns without a rule are copied unchanged (formulas as their values). Free text (for example a
  Notes column) can contain personal data inside the text: AnonFlow treats each cell as one value.
- Whether data counts as anonymous depends on the whole dataset (combinations of age, postcode and
  job can identify people). AnonFlow provides the tools; review the result before sharing.

## Install

**Google Workspace Marketplace:** coming soon.

### Try it from source

**(a) Without tools**

1. Create a new Google Sheets spreadsheet (or open a copy of the one you want to anonymize).
2. Open **Extensions > Apps Script** and rename the project to `AnonFlow` (the menu is named after the
   project).
3. In **Project Settings** (gear icon), tick **Show "appsscript.json" manifest file in editor**.
4. Copy every file from [`src/`](src/) into the project with the same name: `Code.gs`, `Sidebar.html`
   and `Help.html` (use **+ > HTML** and enter the name without `.html`), and replace the contents of
   `appsscript.json`.
5. Save, go back to the spreadsheet and reload it. The menu appears under **Extensions > AnonFlow**.
   Google asks you to authorize the permissions below the first time you use it.

**(b) With [clasp](https://github.com/google/clasp)**

1. Turn on the Apps Script API at <https://script.google.com/home/usersettings>.
2. In this folder run:

   ```bash
   npm install
   npm run deploy -- login    # sign in to Google (once per computer)
   npm run deploy -- setup    # create the Apps Script project and .clasp.json (once)
   npm run deploy -- push     # upload src/
   ```

3. Run `npm run deploy -- open`, then in the Apps Script editor choose **Deploy > Test
   deployments**, select **Editor add-on**, pick a test spreadsheet and click **Install** (or
   **Execute**). Open that spreadsheet and use **Extensions > AnonFlow**.

## Usage

1. Open the sheet with your data; the first row must contain the column headers.
2. Choose **Extensions > AnonFlow > Open Anonymization Panel**. The **Analyze** tab shows the
   detected column types and suggestions. After switching to another sheet, or after inserting or
   moving columns, click **Analyze Current Sheet**; existing rules follow their columns by header.
3. Click **Add Suggested Rules**, or **+ Add Rule** on the **Rules** tab, or apply a template on the
   **Templates** tab. For each rule choose the column, the method and its options, and click
   **Preview**.
4. Choose **New sheet** (recommended) and click **Anonymize Data**: the result appears in a sheet
   named like `Sheet1 (anonymized)`. With **Replace data**, check the list of columns and rows that
   will be overwritten, then click **Yes, Replace Values** (or **Cancel**).
5. Optionally save the rules with **Templates > Save Current Rules**, and check the **Audit** tab.
6. **Extensions > AnonFlow > Help & About AnonFlow** explains every method.

## Permissions

| Scope | Why |
|---|---|
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | Read the sheet you anonymize and write the anonymized sheet (or values), in this spreadsheet only. |
| `https://www.googleapis.com/auth/script.container.ui` | Show the sidebar and the Help dialog. |

## Privacy

- All processing happens inside your Google account; AnonFlow does not send data to any other
  service and loads no external scripts, fonts or stylesheets.
- AnonFlow stores no cell values. It stores the anonymization history (time, sheet names, column
  names, methods, row counts) and the spreadsheet's secret hashing salt in the spreadsheet's add-on
  document properties, and your saved templates (rules, column names, and your own salt if you
  entered one) in your add-on user properties.

## Development

```bash
npm install
npm test          # static checks, runtime smoke tests and unit tests (node:test)
npm run test:ui   # renders the sidebar and Help dialog in headless Chromium (npx playwright install chromium)
npm run check     # readable static-check report
```

Layout:

- `src/` - the add-on: `Code.gs`, `Sidebar.html`, `Help.html`, `appsscript.json`
- `test/` - unit tests (`anonflow.test.mjs`) plus the shared static and smoke tests
- `test-ui/` - browser tests (`ui.test.mjs`, generic; `anonflow-flows.test.mjs`, the main flows)
- `tools/` - static checker, Apps Script mock runtime (`gas-mock`), UI harness and the clasp deploy
  helper (synced from a shared template; do not edit here)
- `specs/` - original design documents (they describe a larger roadmap than what is implemented)

See [TESTING.md](TESTING.md) for the test report and [CHANGELOG.md](CHANGELOG.md) for changes.

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/Primus-Izzy/AnonFlow/issues).
Please run `npm test` and `npm run test:ui` before opening a pull request.

## License

[MIT](LICENSE)
