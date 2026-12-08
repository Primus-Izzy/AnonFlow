# Changelog

## 1.1.0 - 2026-12-08

Built on the owner's latest version (salted SHA-256 hashing, deterministic text categories, escaped
sidebar output, add-on menu and `onInstall`), which is kept. Details, with the owner's line numbers,
are in [TESTING.md](TESTING.md).

### Fixed

- **Analyzing a sheet with a date column broke the sidebar**: the sample values contained `Date`
  objects, which `google.script.run` delivers as `null`, so no rule could be created. The preview
  had the same problem.
- **Options set in the sidebar were ignored when anonymizing** (they were read from the wrong place):
  a custom mask pattern became `****`, "keep start/end" became 2/2, the replacement text became
  `ANONYMIZED` and categories became `Category A`, so the result differed from the preview. The
  preview and the run now use the same code, and the scramble preview shows a real example instead
  of `[SCRAMBLED]`.
- **"Replace data" overwrote the original values as soon as Anonymize Data was clicked.** AnonFlow
  now lists the sheet, the columns with their methods and the rows that will be overwritten, and
  changes nothing until you click **Yes, Replace Values**. It refuses (and changes nothing) if the
  sheet or the rules changed after you confirmed, for example when a collaborator added a row. It
  also no longer rewrites the header row.
- **Rules were tied to column positions only**: after a column was inserted or moved, the run
  anonymized the wrong column (leaving the chosen data readable) and "Replace data" overwrote another
  column. Every rule is now checked against the column header, and nothing is written if a header
  changed; **Analyze Current Sheet** moves the rules to their columns.
- **The second run or preview worked on the anonymized output**, because the output sheet becomes
  the active sheet; AnonFlow now keeps working on the analyzed sheet (found by its ID, even if it is
  renamed), and the history records the source sheet instead of the output.
- **Dates in columns without a rule were turned into text** such as `2024-01-15T05:00:00.000Z` in the
  anonymized sheet, and text that looks like a number or formula (`007`, `=1+1`) was converted when
  written, in both outputs. Untouched columns are now copied exactly, with their number formats.
- **Mask revealed short values**: `bob@x.com` became `bo****b@x.com` and `Alice` became `Al****ce`.
  Masks now keep the first character and domain of emails, at most the first and last 2 characters
  of long values, the first character of 5-7 character values and nothing of shorter ones.
- **"Keep start" or "keep end" of 0 was treated as 2**, revealing characters you asked to hide.
- **Categories**: numbers stored as text (common after a CSV import) and other text got a label
  picked from all categories, range labels included, so `34` stored as text could become `50+`;
  ranges were read with `parseInt`, so decimals were cut and negative ranges broke. Numbers stored as
  text now use the ranges, text uses the groups and then the plain labels, and everything else gets
  the "anything else" label. Two predefined templates are corrected as well: the Financial ranges
  left gaps (1000.50 would have become "Other") and the Research categorize rule had no categories
  (every response would have become "Category A").
- Hash input depended on the server's time zone for dates, and identical values with different case
  or surrounding spaces got different codes. The hash salt is now created under a lock, so two first
  runs at the same moment cannot store two different salts.
- Applying a predefined or saved template only showed "Applied template" and changed nothing; it now
  creates the rules for the matching columns.
- The history stopped recording runs once it exceeded the 9 KB property limit (about 40 runs); old
  entries are now dropped to make room, and only the add-on itself can write the history (the sidebar
  could add made-up entries). Saved templates had the same limit and used timestamp IDs.
- Switching to the Audit tab after a successful run threw an error (`event` is undefined in the
  callback), and buttons that switched tabs highlighted the wrong element.
- Empty and header-only sheets produced an empty analysis or an empty output sheet; they now get a
  clear message. Invalid rules (missing column, column that no longer exists, two rules for one
  column, missing categories or own salt) are rejected on the server with a clear message.
- Numeric text such as ZIP codes was detected as dates; phone numbers are now detected.
- Messages disappeared after 5 seconds, errors included, and appeared at the bottom of the panel; the
  ignored `setWidth(350)` is removed and the manifest time zone is `Etc/UTC`. History and template
  dates use the spreadsheet's time zone instead of the browser's.

### Added

- Your own hashing salt (the same codes in every spreadsheet that uses it) and "ignore upper/lower
  case".
- Numbered replacement (`Participant 1`, `Participant 2`, ...: same value, same label; no mapping kept).
- Categories as text lines: number ranges with decimals or negative numbers, text groups
  (`Management: CEO, CTO`), plain labels, and a configurable label for everything else.
- Phone number detection, method suggestions and an **Add Suggested Rules** button; the sheet is
  analyzed when the panel opens.
- Templates match columns by header and type; saved templates are stored in your Google account and
  available in all your spreadsheets; templates saved by 1.0 in a spreadsheet are still listed.
- Help & About dialog with a table of what each method can and cannot undo, and advice on sharing
  only the anonymized data.
- Unit tests that check consistency, reversibility and the refusal paths, browser flow tests,
  TESTING.md and Marketplace listing data.

### Changed

- The output sheet is named `<sheet> (anonymized)` (numbered if taken) instead of
  `<sheet>_Anonymized_<timestamp>`; an existing sheet is never cleared or overwritten.
- The sidebar shows messages at the top and no longer loads fonts and icons from Google Fonts (the
  shield icon is drawn in the page).
- The menu item "About AnonFlow" is now "Help & About AnonFlow" and opens a dialog instead of an alert.
- MD5 is not offered for new rules; MD5 rules from older templates keep working, salted.

### Removed

- The unused `validateConfig` and `include()` functions (validation now runs on every request).

## 1.0.0

- Original release: column analysis, hash, mask, partial mask, scramble, replace and categorize
  methods, new-sheet or in-place output, templates and an anonymization history.
