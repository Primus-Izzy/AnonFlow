# AnonFlow test report

Version 1.1.0, tested 2026-12-08. Built on the owner's latest version of AnonFlow (`/home/user/gsheet/AnonFlow`), with the fixes and features of our review of the January copy ported onto it. Line numbers in the tables refer to the owner's files.

AnonFlow keeps the two narrow scopes it had: `spreadsheets.currentonly` and `script.container.ui`. No restricted scope is needed.

## Design decisions

- **"Replace data" makes no backup copy.** The owner's audit noted that in-place mode overwrites the originals with no backup. A backup tab would keep the personal data inside the spreadsheet that is about to be shared, which defeats the purpose. Instead: **New sheet** stays the default; "Replace data" only runs after the user confirms an exact description computed by the server (sheet, columns with their methods, rows), and the server refuses if anything changed since; the confirmation says that only File > Version history can bring the values back.
- **Always salted (the owner's design).** Our earlier review offered "no salt"; it is dropped. The owner's construction is kept exactly: SHA-256 of the spreadsheet's secret salt, `|` and the value, with the salt in the document property `anonflow_hash_salt`. Users who need the same codes in several spreadsheets can enter their own salt. MD5 is not offered; MD5 rules from older templates still work, salted.
- **Saved templates are personal.** They are stored in the user's properties (one per template), so they are available in all of the user's spreadsheets and not shared with every editor of a file. Templates saved by 1.0 in a spreadsheet are still listed, applied and deletable.
- **Nothing is loaded from the internet** (no Google Fonts, no icon font), so the sidebar works offline and no request reveals that someone is anonymizing data.

## How it was tested

| Layer | Command | What it covers | Result |
|---|---|---|---|
| Static checks | `npm run check` (also part of `npm test`) | Syntax, sidebar to server wiring, menu handlers, Apps Script API usage typechecked against `@types/google-apps-script`, manifest scopes, inline handlers, unescaped `innerHTML` | 0 errors, 0 warnings (the owner's version: 0 errors, 0 warnings) |
| Runtime smoke tests | `npm test` | The add-on loads, `onOpen` builds the menu in `AuthMode.NONE` and `FULL` with `createAddonMenu()`, `onInstall` works, every menu item runs on a sample spreadsheet, alone and one after another | pass |
| Unit tests | `npm test` (`test/anonflow.test.mjs`) | 22 tests, listed below | 22/22 pass |
| Browser test (generic) | `npm run test:ui` (`test-ui/ui.test.mjs`) | Renders the sidebar and the Help dialog in headless Chromium with `google.script.run` wired to the real server code, fills fields and clicks every visible button | pass |
| Browser test (flows) | `npm run test:ui` (`test-ui/anonflow-flows.test.mjs`) | Three scripted sessions, described below | pass |

Totals: `npm test` 32 tests (static, smoke and unit), 32 pass, 0 fail; `npm run test:ui` 6 tests, 6 pass, 0 fail.

Hash codes are checked against SHA-256 and MD5 computed independently with Node's `crypto`, so the tests check the claims rather than repeat the implementation.

### Unit tests (`test/anonflow.test.mjs`)

1. Menu captions and handlers; Help opens as a dialog titled "AnonFlow 1.1.0: help and about" with the "Can it be reversed?" table and the Version history advice, without "no salt", MD5 or "Template-based rules", and without links that load anything; the sidebar sets no width and loads no fonts; `onInstall` builds the menu.
2. Analysis reaches the sidebar as plain data (no `Date` objects), with the sheet ID; types email, phone, number, date and text; suggestions; blank cells not counted; empty and header-only sheets get clear messages; the analyzed sheet is found again by its ID.
3. Hash consistency: the same value gets the same 64-character SHA-256 code in every row, in a second run and in the preview; `Alice Johnson` and ` alice JOHNSON ` match unless "ignore case" is off.
4. The owner's salting: codes equal `sha256(salt + "|" + value)` with the stored salt (at least 64 characters), are not the plain SHA-256 or MD5 of the value, the salt is created once and kept, another spreadsheet gets other codes; an old "no salt" rule still gets the salt; an old MD5 rule gives a salted MD5.
5. Your own salt gives the same codes in two spreadsheets (`sha256("<salt>|value")`); an empty own salt is refused.
6. Dates are hashed by their date and time in the spreadsheet's time zone (New York, then Tokyo).
7. Mask and partial mask: emails keep only the first character and the domain, short values are fully masked, "keep" 0 is respected, at least 4 stars hide the length, the default keeps 2 and 2, invalid values and an unknown sheet are reported.
8. Scramble keeps the same values in another order, leaves the other columns in place, stores no mapping; its preview says it is one possible order.
9. Numbered replacement: same value, same label (`Participant 1..3`); fixed replacement; no names stored; the preview says numbering is random.
10. Categorize: ranges with both ends included and decimals, case-insensitive text groups, the same output on every run; the owner's plain labels spread text deterministically (the same text gets the same label every run), numbers are never spread over text labels; numbers stored as text (`'34`, `1,000`) use the ranges and other text gets "Other" (N10); invalid lines, no categories and reversed ranges are refused.
11. **New sheet**: the original is untouched, headers kept, dates stay dates, `007` and `=1+1` stay text with no formulas, decimals kept; a second run goes to "People (anonymized) 2".
12. **Extra rule 1**: a sheet of the user called "People (anonymized)" is left exactly as it was; the output goes to "People (anonymized) 2". (AnonFlow never calls `clear()`; output always goes to a new sheet with an unused name.)
13. The analyzed sheet is used by its ID: after the output sheet becomes active, a second run still reads "People" (not "People (anonymized) (anonymized)"); the history names the source and the output sheet; a deleted sheet's ID is reported.
14. A column inserted after the analysis: the run is refused ("column B is now "Name", not "Email" ... Nothing was changed"), no sheet is created, nothing changes; the preview checks the header too.
15. **Replace data, confirmation**: without a confirmation, or with a made-up one, the run is refused with "Nothing was changed"; `prepareAnonymization` returns the columns ("Phone (column C): Partial mask"), rows 2 to 5 and the Version history warning, and changes nothing (no sheet, no history entry); with the confirmation only the rule column's data cells change: the header, every other cell and the `=LEN(A2)` formulas in another column are kept, no sheet is created, the history records "replace".
16. **Replace data, refusal paths**: after the confirmation, a row added, a row removed, a column inserted, the header renamed, an option changed, a rule added or another sheet each make the run refuse with "Nothing was changed", write nothing and record nothing.
17. Output that looks like a formula (a mask pattern `=1+1`, a replacement `=IMPORTXML(...)`) is written as text, in a new sheet and when replacing.
18. Invalid configurations (no rules, none enabled, no column, column M on an 8-column sheet, unknown method, two rules on one column, long mask pattern, long replacement, header mismatch) are refused and nothing is written.
19. The history records source, output, rows and rules without data values, with dates in the spreadsheet's time zone, newest first; across 120 runs every run is recorded and the property stays under 8.5 KB and 100 entries (bug 12); the sidebar cannot write history entries (N11).
20. The owner's predefined templates (no regular expressions sent to the sidebar): PII maps Name, Email, Phone and Age, its age groups give `26-35`, `18-25`, `50+` and `Other` for 17, phones keep 2 and 2 characters; Financial maps Account, Card and Amount, 1000.5 falls in "Medium" (N6), cards keep 4 and 4; Research maps Participant, Name and Response, and the run asks for categories instead of writing "Category A" (N8); a template that matches nothing lists its rules as unmatched.
21. Saved templates: stored in the user's properties, listed with a date, re-applied by column name after a column was inserted, own salt and categories kept, deleted; deleting twice, an empty name and invalid categories are refused.
22. A template saved by 1.0 (full rule objects with `options.hashType` and `options.categories` arrays) is listed, applied (`18-30: Young` and a plain label), keeps salted MD5, and is deleted from the document property.

### Browser flow tests (`test-ui/anonflow-flows.test.mjs`)

Every request the page makes to the internet fails the test, as do page errors, console errors, unexpected browser dialogs and return values `google.script.run` could not deliver.

1. In a 300 x 900 px sidebar: the sheet is analyzed on opening; a header `Email <img src=x onerror=...>` is shown as text and no script runs; **Add Suggested Rules** adds hash, mask and partial mask rules, the hash rule shows the owner's "SHA-256 (salted)" text; **Preview** shows 64-character codes; **Anonymize Data** writes "Clients (anonymized)" with exactly the previewed codes, copies the other columns and leaves the original unchanged; the Audit tab shows the run. With the output sheet active and the original renamed, the preview and a second run still use the analyzed sheet. No horizontal scrolling.
2. In a 300 x 600 px sidebar, **Replace data** for the Phone column: the confirmation (scrolled fully into view) names 1 column, rows 2 to 4 and Version history, and nothing changes; a collaborator adds a row, then **Yes, Replace Values** is refused by the server ("now has 4 data rows. Nothing was changed"), the error is in view; changing a rule option hides an open confirmation; **Cancel** changes nothing; confirming again (rows 2 to 5) replaces only the Phone column of the 4 rows.
3. Templates: **Apply** on the PII template (no question, as there were no rules) fills in 4 rules with the right columns, the owner's age groups and keep 2; **Save Current Rules** saves "Client export (example)" (the description `Monthly <b>export</b>` is shown as text); applying it asks before replacing the current rules; **Delete** asks and removes it; the Help link opens the Help dialog.

### Mutation check

Each of these was re-introduced in a scratch copy and made at least one test fail (19 of 19). Server: no confirmation check; no header check; reusing and clearing an existing output sheet; a confirmation signature without the options; no row-count check; no sheet check; the history not trimmed by size; no formula guard; the history naming the active sheet; finding the sheet by name only; random category labels; unsalted hashing. Sidebar: "Replace data" without the server's confirmation; the confirmation not sent back; rule edits not withdrawing an open confirmation; the confirmation not scrolled into view; the header not escaped; the preview reading the active sheet; requests without the sheet ID.

## What the owner's version had already fixed

Compared with the January original: text categories are deterministic (`stableBucketFor_`, `Code.gs:314-331`, `388-391`, our bug 8); hashes are SHA-256 of a random per-document salt and the value (`Code.gs:275-312`, our bug 9), and the sidebar only offers "SHA-256 (salted)" with an explanation (`Sidebar.html:705-707`); sheet data is escaped with `escapeHtml` (`Sidebar.html:564` and its uses, our bug 20); the menu is built with `createAddonMenu()` and `onInstall` builds it (our bug 27); the save-template labels have `for` attributes. All of this is kept.

## Our bugs, checked against the owner's version

| # | Where (owner) | Symptom | Decision |
|---|---|---|---|
| 1 | `Code.gs:65-67`, `73`, `82` | `getSheetInfo` returns raw sample values and headers; a `Date` among them makes `google.script.run` deliver `null` and the sidebar fails on `result.error`: on any sheet with a date column no rule can be created. | Still present; fixed: samples and headers are display text. Test 2. |
| 2 | `Code.gs:585-586`, `615` | `previewAnonymization` returns the raw values (same `null` problem). | Still present; fixed: plain text. Tests 3, 7. |
| 3 | `Code.gs:222-254`, `596-611` | The run reads `rule.hashType`, `rule.maskPattern`, `rule.keepStart`/`keepEnd`, `rule.replacement` and `rule.categories`, but the sidebar sends them in `rule.options`: every option is ignored in the run (custom mask pattern, keep values, replacement text and categories fall back to the defaults, categories to "Category A") while the preview uses them, so the result differs from the preview. The scramble preview shows "[SCRAMBLED]". | Still present; fixed: one normalization of the options (nested or flat) and one code path for the preview and the run; the scramble preview shows one possible order. Tests 3, 7-10. |
| 4 | `Code.gs:139` | `JSON.parse(JSON.stringify(values))` turns dates in columns without a rule into ISO text in the new sheet. | Still present; fixed: rows copied with `slice()`, number formats copied. Test 11. |
| 5 | `Code.gs:168-169`, `181-183` | Output is written as typed values: `007` becomes `7` and `=1+1` a live formula (LIVE_TEST_FINDINGS.md, formula injection). | Still present; fixed: text Sheets would convert gets a leading apostrophe, in both outputs. Tests 11, 17. |
| 6 | `Code.gs:254`, `602` | `rule.keepStart \|\| 2`: a "keep" value of 0 becomes 2, revealing characters the user wanted hidden. | Still present; fixed: 0 is respected, values checked (0-20). Test 7. |
| 7 | `Code.gs:336-353` | `maskValue` reveals short values: `bob@x.com` gives `bo****b@x.com`, `Alice` gives `Al****ce`. | Still present; fixed: emails keep the first character and the domain; other values at most 2 and 2 characters, the first character for 5-7 characters, nothing below. Test 7. |
| 8 | `Code.gs:388-391` | Text got a random category. | Already fixed by the owner (`stableBucketFor_`); kept for plain labels, after ranges and groups (see N10). Test 10. |
| 9 | `Code.gs:219-222`, `278-312`, `597-598` | Unsalted MD5 by default. | Already fixed by the owner (salted SHA-256); kept exactly, plus a lock (N4) and an optional own salt. Tests 3-5. |
| 10 | `Code.gs:222`, `598` | The hash input is `value.toString()`: dates depend on the server's time zone and format, and `Alice` and ` alice ` get different codes. | Still present; fixed: canonical text (dates in the spreadsheet's time zone, trimmed, case ignored unless switched off). Tests 3, 6. |
| 11 | `Code.gs:130`, `159-161`, `577` | The new output sheet becomes the active sheet and every function works on the active sheet, so a second run or preview anonymizes the output. | Still present; fixed: the sidebar sends the analyzed sheet's ID (and name) with every request. Test 13; flow test 1. |
| 12 | `Code.gs:496-524` | The history keeps up to 100 entries in one document property; past 9 KB `setProperty` fails and the error is only logged, so runs stop being recorded after about 40. | Still present; fixed: the oldest entries are dropped so the property stays under 8.5 KB (and 100 entries). Test 19. |
| 13 | `Code.gs:444-460` | All templates in one document property (same 9 KB limit), with timestamp IDs, shared with every editor. | Still present; fixed: one user property per template with a UUID (see Design decisions). Tests 21, 22. |
| 14 | `Code.gs:543-570` | `validateConfig` is never called (the owner's `dead` checker agrees): out-of-range columns and two rules on one column go through. | Still present; removed, replaced by validation of every rule on every request. Test 18. |
| 15 | `Code.gs:54` | `getNumRows() === 0` is never true: an empty sheet is analyzed as one empty column, a header-only sheet gives an empty output sheet. | Still present; fixed: clear messages. Test 2. |
| 16 | `Code.gs:104-116` (`107`) | `Date.parse` detects numeric text (ZIP codes) as dates; phone numbers are not detected. | Still present; fixed: detection on display text (email, phone, number, date, text). Test 2. |
| 17 | `Code.gs:160` | Output sheet named `<sheet>_Anonymized_<milliseconds>`. | Still present; fixed: `<sheet> (anonymized)`, numbered when the name is taken. Tests 11, 12. |
| 18 | `Sidebar.html:910-918` | Applying a predefined or saved template only shows "Applied template" and creates no rules (simulated). | Still present; fixed: `getTemplateRules` builds the rules for matching columns (by header and detected type; saved templates by column name) and names the rules it could not place. Tests 20-22; flow test 3. |
| 19 | `Sidebar.html:547-562`, `857` | `switchTab` uses the global `event`; after a successful run `switchTab('audit')` throws, and buttons that switch tabs highlight the wrong element. | Still present; fixed: tabs selected by `data-tab`. Flow tests. |
| 20 | `Sidebar.html:564` and its uses | Sheet data inserted into the page unescaped. | Already fixed by the owner; kept. The remaining sites put escaped names and IDs inside `onclick` strings (`Sidebar.html:879`, `895`, `902`), where HTML escaping does not protect a JavaScript string (harmless today: constant names and numeric IDs); handlers now get IDs reduced to letters, digits, `_` and `-`. Flow tests 1, 3. |
| 21 | `Sidebar.html:721`, `726` | `parseInt` of an empty number field gives `NaN`. | Still present; fixed: the raw value is sent and checked on the server. Test 7. |
| 22 | `Sidebar.html:779-792` | Categories are parsed with `parseInt`: decimals are cut (`0.5-1.5`), negative ranges (`-10--1`) break, a label containing a dash (`High-risk: x`) is misread as a range. | Still present; fixed: the server parses ranges with decimals and negative numbers, text groups and plain labels, with clear errors. Test 10. |
| 23 | `Sidebar.html:825-849` | "Replace data" overwrites the original values as soon as **Anonymize Data** is clicked. | Still present; fixed, stricter than our earlier count-only `confirm()`: the server describes exactly what will be overwritten, nothing runs before **Yes, Replace Values**, and the server refuses when the rows, the headers or the rules changed since (see Design decisions). Tests 15, 16; flow test 2. |
| 24 | `Sidebar.html:8-9` | Material Icons and Google Sans are loaded from Google Fonts; when blocked, icon names such as "analytics" appear in the buttons. | Still present; fixed: no external resources; the owner's shield icon is drawn inline as SVG. Test 1; flow tests. |
| 25 | `Sidebar.html:899`, `999` | Dates formatted in the browser's time zone. | Still present; fixed: formatted on the server in the spreadsheet's time zone. Tests 19, 21. |
| 26 | `Sidebar.html:537`, `568`, `1011-1017` | Messages at the bottom of the panel vanish after 5 seconds, errors included; the `info` style used for "Analyzing sheet data..." does not exist. | Still present; fixed: messages at the top, errors stay until closed, `info` style added. Flow tests. |
| 27 | `Code.gs:9-16`, `640-642` | `createMenu` instead of `createAddonMenu`, no `onInstall`, no manifest. | Already fixed by the owner; kept. Test 1 and the smoke tests. |

Summary: the owner's version had fixed 4 of our 27 bugs (8, 9, 20, 27); 23 were still present. All are fixed.

## New bugs found in this review

| # | Where (owner) | Symptom | Fix |
|---|---|---|---|
| N1 | `Code.gs:24` | `setWidth(350)` on the sidebar is ignored (sidebars are 300 px). | Removed; the layout is checked at 300 px. Test 1; flow tests. |
| N2 | `appsscript.json:2` | Manifest time zone `Africa/Lagos`. | `Etc/UTC`; dates are hashed and shown in the spreadsheet's time zone. Test 6. |
| N3 | `Code.gs:503` | The history records `getActiveSheet()` after `insertSheet` made the output sheet active, so every "New sheet" run is logged under the output's name instead of the source. | The source sheet and the output sheet are recorded. Tests 13, 19. |
| N4 | `Code.gs:288-298` | The salt is created without a lock: two first runs at the same moment (two editors, or two sidebars) can store two different salts, and the codes of the first run then match nothing later. | Created under a document lock and re-read inside it. (The mock's lock never contends; checked by reading the code.) |
| N5 | `Code.gs:181-183` | "Replace data" writes each rule column from row 1, so the header cell is rewritten with its value (a header formula is lost). | Only rows 2 and below of the rule columns are written. Test 15. |
| N6 | `Code.gs:420-424` | The Financial template's ranges 0-1000, 1001-10000 and 10001-100000 leave gaps: 1000.50 or 10000.75 become "Other". | Contiguous ranges; the first range that contains an amount wins. Test 20. |
| N7 | `Code.gs:143-150`, `179-185`; `Sidebar.html:837-840` | Rules only carry a column index. A column inserted, deleted or moved after the analysis (by the user or a collaborator) makes the run anonymize the wrong column, leaving the chosen data readable, and "Replace data" then overwrites another column's values. | Each rule carries its header; the server refuses with "Nothing was changed" when the header at that position differs, and **Analyze Current Sheet** moves the rules to their columns by header. Tests 14, 16, 21. |
| N8 | `Code.gs:433`, `374` | The Research template's categorize rule has no categories, so every response would become "Category A". | The rule asks for categories, and the run refuses until they are entered. Test 20. |
| N9 | `Code.gs:31-44` | About shows "v1.0" and lists "Template-based rules", which did nothing (bug 18). | Replaced by the Help & About dialog, which describes what exists. Test 1. |
| N10 | `Code.gs:376`, `388-391` | Only real numbers are compared with the ranges; numbers stored as text (common after a CSV import) and any other text get a label picked by hash from all categories, range labels included, so `34` stored as text can become `50+`. | Numeric text is compared with the ranges; text is matched with the groups and then spread over plain labels only; anything else gets the "anything else" label. Test 10. |
| N11 | `Code.gs` `saveAnonymizationLog` (found in the final review) | The history writer was a public function, so `google.script.run` from any sidebar could add made-up entries to the history. | Renamed `saveAnonymizationLog_`, so only the server can write the history. Test 19. |

## Features ported from our review

- Display-text analysis (no `Date` values) with phone detection, samples, suggestions and **Add Suggested Rules**; the sheet is analyzed when the panel opens.
- One code path for the preview and the run; previews for scramble and numbered replacement.
- Safer masks, "keep" 0, validation of every option on the server.
- Canonical hashing text (dates in the spreadsheet's time zone, optional case and space insensitivity) and an optional own salt on top of the owner's salting.
- Numbered replacement (`Participant 1`, `Participant 2`, ...).
- Categories as text: ranges with decimals and negative numbers, text groups and an "anything else" label, together with the owner's plain labels.
- Exact copy of untouched columns with number formats; formula-injection guard; `<sheet> (anonymized)` names; existing sheets never reused.
- The analyzed sheet found by its ID; real template application; personal saved templates; the history within the property limit; dates in the spreadsheet's time zone.
- Sidebar: tabs without the global `event`, persistent errors at the top, busy states, the Help dialog, no external resources.

## Owner features changed or removed

- `validateConfig` is removed: it was never called (the owner's `dead` checker reports it); every request is validated by `normalizeRules_` instead. `include` is removed as unused.
- The "About AnonFlow" alert (version 1.0, a feature list including the simulated templates) is replaced by the Help & About dialog; the menu item is "Help & About AnonFlow".
- The Google Sans and Material Icons stylesheets are removed (bug 24); 'Google Sans' stays first in the font list and the shield icon is inline SVG.
- Saved templates move from one document property to the user's properties (bug 13); the owner's document templates stay readable.
- The predefined templates keep the owner's names, descriptions, methods, keep values and age groups; they now say which columns they apply to, the Financial ranges are contiguous (N6) and the Research categorize rule asks for categories (N8). Categories are edited as text lines instead of `{ min, max, label }` objects; 1.0 objects are converted.
- Text spread over labels: the owner's `stableBucketFor_` is kept, but only plain labels are used, after ranges and groups (N10).
- The history keeps the owner's property and 100-entry limit, trimmed to fit (bug 12), and records the output sheet and the row count as well.
- Output sheets are named `<sheet> (anonymized)` instead of `<sheet>_Anonymized_<milliseconds>`.

## Checkers

- `npm run check`: 0 errors, 0 warnings.
- The owner's checkers (`/home/user/gsheet/tools`, copied to a scratch folder and run on the final `src/` laid out as `AnonFlow/`): `addon`, `apisig`, `blast`, `callgraph`, `crud`, `dead`, `finance`, `formula`, `honesty`, `idtest`, `injection`, `locale`, `logic`, `preview`, `run`, `scopes`, `silent`, `smoke`, `stub`, `tz`, `undo`, `ux`, `wiring`, `xss` report no findings. Notes and disagreements:
  - `blast` and `formula` each picked `cleanText_` as a "transform" (its name starts with "clean" and it takes one argument); it is a text helper that writes nothing. Neither checker runs the anonymization, which the unit tests cover (tests 11, 15).
  - `preview` reports 0 pairs: it does not know `prepareAnonymization`/`anonymizeData` or `previewAnonymization`; tests 3 and 15 check that the preview and the preparation change nothing and match the run.
  - `injection` fed no payloads (it only calls add/create functions); test 17 covers formula-looking output.
  - `smoke`: "Files that made no bridge call on load: AnonFlow/Help.html" is informational (Help is static).
  - On the owner's version their checkers report only `validateConfig` as unreachable (`dead`, agreeing with bug 14). `honesty` and `stub` do not see the simulated template application (bug 18); `tz` only scans server code, so it misses the browser-time-zone dates (bug 25); `smoke` loads the sidebar without analyzing a sheet, so it cannot see the `Date` values that break it (bugs 1, 2); none of them notices the ignored options (bug 3), the global `event` (bug 19), the formula re-parsing (bug 5) or the missing confirmation (bug 23).

## Mock gaps worked around (not edited)

- `LockService` never contends in the mock, so the salt lock (N4) is checked by reading the code.
- The mock shows a date at midnight as `1/15/2024 0:00:00` because it ignores the cell's number format, while Sheets shows `1/15/2024`; only the samples on the Analyze tab differ.
- `build-site` shows only the first 26 rows and the sheet named in `marketplace.json`; the screenshot uses labelled example data created in its setup step (a "Customer list (example)" spreadsheet, anonymized once so the grid shows the output sheet).

## Known limitations

- Hashing with the spreadsheet's salt is pseudonymization: people who use AnonFlow in the same spreadsheet can hash a guessed value and compare it with a code.
- Scramble keeps the real values; mask and partial mask keep some characters (email domains, last digits) readable.
- The original data stays in the spreadsheet (New sheet) or in Version history (Replace data); share a copy of the anonymized tab only.
- Each cell is treated as one value: personal data inside free text is not detected.
- Numbered replacement is consistent within one run only; scrambling uses `Math.random` (fine for shuffling, not a cryptographic random source). Which plain label a text gets is arbitrary, though stable within a spreadsheet.
- Works on one sheet at a time, whose first row must be the headers; formulas are copied to the new sheet as their values, and formulas in a replaced column become anonymized values; only number formats are copied.
- The "Replace data" confirmation covers the sheet, the rows, the headers and the rules, not each value: a value edited between the confirmation and the run is anonymized as it is at the time of the run.
- AnonFlow does not create new spreadsheet files (that would need Drive access); use Copy to > New spreadsheet.
- Very large sheets are processed in one execution, which Apps Script limits to 6 minutes.

## Manual checklist (real Google Sheets)

1. Install from source and reload: **Extensions > AnonFlow** shows Open Anonymization Panel and Help & About AnonFlow; Help opens. In the browser's developer tools the sidebar makes no request to fonts.googleapis.com; it fits the 300 px panel without horizontal scrolling.
2. Open the panel on a sheet with headers and a date column: the sheet is analyzed straight away, with types and samples (bug 1).
3. **Add Suggested Rules**, **Preview** each rule, **Anonymize Data** with **New sheet**: the original is unchanged; dates and text such as `007` are intact; a cell holding the text `=1+1` is still text, and a replacement text `=1+1` is written as text, not computed (LIVE_TEST_FINDINGS.md, formula injection).
4. Hash a column twice: identical inputs map to identical codes in both runs, and `Alice` matches ` alice ` (WAVES.md: "identical inputs must map identically (salted SHA-256)").
5. **Replace data**: the confirmation names the sheet, the columns with their methods and the rows (LIVE_TEST_FINDINGS.md: name the range an operation touches). Before clicking **Yes, Replace Values**, add a row from another browser tab: the run is refused with "Nothing was changed". Confirm again: only the rule columns change, a formula in another column survives (LIVE_TEST_FINDINGS.md, formula preservation), and File > Version history still shows the original values.
6. After analyzing, insert a column to the left of a rule's column and click **Anonymize Data**: refused with "Nothing was changed". Click **Analyze Current Sheet**: the rules follow their columns.
7. In two spreadsheets, hash the same values with the same own salt: the codes match.
8. Apply the PII template to a sheet with Name, Email, Phone and Age columns; save a template, open another spreadsheet and check it is listed there; delete it.
9. The Audit tab lists the runs with the source sheet's name, times in the spreadsheet's time zone and no data values.
10. In a new spreadsheet, two editors open the panel and hash a column at the same moment: both get the same codes (N4).
11. Right-click the anonymized tab > Copy to > New spreadsheet, and share only that file.
