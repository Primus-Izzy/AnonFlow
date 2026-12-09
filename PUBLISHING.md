# Publishing AnonFlow on the Google Workspace Marketplace

This guide takes AnonFlow from this repository to a public listing on the
[Google Workspace Marketplace](https://workspace.google.com/marketplace). Steps 1 to 3 are done once
per Google account; the rest once per add-on. Google's reference:
[Publish an add-on](https://developers.google.com/workspace/add-ons/how-tos/publish-add-on-overview),
[Configure the Marketplace SDK](https://developers.google.com/workspace/marketplace/enable-configure-sdk),
[Create a store listing](https://developers.google.com/workspace/marketplace/create-listing).

**OAuth verification needed:** yes, sensitive-scope verification (free; Google asks for a demo video and it typically takes up to about 10 days).
Check the classification Google shows for each scope on the consent screen's Data Access page; it is authoritative.

## 1. Prepare your computer (once)

1. Install [Node.js](https://nodejs.org) 22 or later and [Git](https://git-scm.com).
2. Turn on the Apps Script API for your Google account: <https://script.google.com/home/usersettings>.
3. In this folder: `npm install`, then `npm run deploy -- login` (opens a browser to sign in).

## 2. Website and domain (once for all add-ons)

The listing needs a homepage, privacy policy, terms of service and support URL. They are already
written for AnonFlow and served by GitHub Pages:

| Page | URL |
|---|---|
| Homepage | https://primus-izzy.github.io/AnonFlow/ |
| Privacy policy | https://primus-izzy.github.io/AnonFlow/privacy.html |
| Terms of service | https://primus-izzy.github.io/AnonFlow/terms.html |
| Support | https://github.com/Primus-Izzy/AnonFlow/issues |

They are published from the `Primus-Izzy.github.io` repository (Settings > Pages > Deploy from
branch `main`, folder `/`). For the OAuth consent screen, Google must see that you own the domain:
in [Google Search Console](https://search.google.com/search-console) add the URL-prefix property
`https://primus-izzy.github.io/`, choose *HTML file* verification, and put the downloaded file in `publish/site-extra/` of
the GSheet-Addons repository (the website is rebuilt from that repository each time it is published,
so a file committed straight to `Primus-Izzy.github.io` would be removed). Once the website has been
published again with the file, press Verify. One verification covers all add-ons.

## 3. Create the Apps Script project

```bash
npm run deploy -- setup
npm run deploy -- push
```

`setup` creates a standalone Apps Script project called "AnonFlow" and writes `.clasp.json`
(keep it; it is ignored by git). To try the add-on before publishing: `npm run deploy -- open`, then
in the Apps Script editor **Deploy > Test deployments > Install**, open any spreadsheet and use
**Extensions > AnonFlow**.

## 4. Google Cloud project

1. In the [Google Cloud console](https://console.cloud.google.com/projectcreate) create a project
   named `anonflow`. Note its **project number** (Dashboard).
   Publishing needs this *standard* project; the default one Apps Script creates cannot be used.
2. In the Apps Script editor: **Project Settings > Google Cloud Platform (GCP) Project > Change
   project**, paste the project number, and confirm.

## 5. OAuth consent screen (Google Auth Platform)

In the Cloud console open **Google Auth Platform** (formerly *OAuth consent screen*):

- **Branding**: App name `AnonFlow` (50 characters max, must not contain "Google"); user support
  email; app logo `docs/assets/logo-120.png`; app homepage, privacy policy and terms links from the
  table above; authorized domain `primus-izzy.github.io`; developer contact email.
- **Audience**: User type **External**, then **Publish app** so the status is *In production* (an app
  left in *Testing* or set to *Internal* is a common rejection reason).
- **Data access**: add exactly these scopes (the same list as `src/appsscript.json`):

| Scope | What users see | Justification to paste |
|---|---|---|
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | View and manage the spreadsheet you use the add-on in | Reads the sheet the user anonymizes and writes the anonymized sheet or values, in the current spreadsheet only. |
| `https://www.googleapis.com/auth/script.container.ui` | Display and run third-party web content in prompts and sidebars inside Google applications | Shows the AnonFlow sidebar and the Help dialog inside Google Sheets. |

- **Verification**: submit the app for verification. Record a short screen video (unlisted YouTube
  link) that shows installing AnonFlow, the consent screen with the scopes above, and each feature
  that uses them.
  You can configure the Marketplace listing while verification is pending, but cannot publish until
  it is approved.

## 6. Google Workspace Marketplace SDK

1. **APIs & Services > Library**: enable **Google Workspace Marketplace SDK**.
2. Create a version to publish:
   ```bash
   npm run deploy -- release "AnonFlow 1.1.0"
   ```
   It prints the **Script ID** and **version number**.
3. Marketplace SDK > **App Configuration**:
   - App visibility: **Public**. This choice is permanent.
   - Installation settings: Individual + Admin install.
   - App integration: **Google Workspace add-on > Editor add-on > Sheets add-on**: enter the Script
     ID and the version number.
   - OAuth scopes: the same scopes as in step 5.
   - Developer information: name, website `https://primus-izzy.github.io/AnonFlow/`, email.
4. Marketplace SDK > **Store Listing**:

| Field | Value |
|---|---|
| App name | AnonFlow |
| Short description (200 characters max) | Anonymize or pseudonymize personal data column by column: salted hashes, masks, shuffling, numbered labels and categories, with previews, templates and a history. |
| Detailed description | the `description` text in `marketplace.json` (copy below) |
| Category | Utilities |
| Application icon 128x128 | `docs/assets/icon-128.png` |
| Application icon 32x32 | `docs/assets/icon-32.png` |
| Card banner 220x140 | `docs/assets/banner-220x140.png` |
| Screenshots (1280x800) | `docs/assets/screenshot-1.png`; add real screenshots from your own spreadsheets too |
| Terms of service URL | https://primus-izzy.github.io/AnonFlow/terms.html |
| Privacy policy URL | https://primus-izzy.github.io/AnonFlow/privacy.html |
| Support URL | https://github.com/Primus-Izzy/AnonFlow/issues |

Detailed description to paste:

```text
AnonFlow helps you protect personal data in Google Sheets before you share or analyze it. It analyzes the columns of a sheet, detects emails, phone numbers, numbers, dates and text, and suggests a method for columns that look personal.

For each column you choose a method: a hash code (SHA-256 with a secret salt of the spreadsheet, so the same value always gets the same code but nobody can look codes up; or your own salt to get the same codes in other spreadsheets), a mask such as a****@example.com, a partial mask that keeps for example the last 4 digits, a shuffle of the values between rows, a fixed or numbered replacement such as Participant 1, or categories such as age ranges. Every rule has a preview that uses exactly the same code as the real run.

By default the result goes to a new sheet: the original stays untouched and the other columns are copied exactly. You can also replace the original values: AnonFlow then first lists exactly which columns and rows will be overwritten, and only runs after you confirm, refusing if the sheet or the rules changed in the meantime. Rules are checked against the current column headers, so a column that was moved is never anonymized by mistake.

Predefined templates for personal, financial and research data fill in rules for matching columns, and you can save your own templates for reuse in all your spreadsheets. The built-in help explains what each method can and cannot undo, and a history lists past runs without storing any data.

AnonFlow processes your data inside your Google account, sends nothing to other services and loads nothing from the internet.

Features:
- Column analysis with detection of emails, phone numbers, numbers, dates and text
- Suggested rules for columns that look personal
- Salted SHA-256 hashing: a secret salt per spreadsheet, or your own salt for the same codes in other files
- Masking and partial masking (for example keep only the last 4 digits)
- Scramble values between rows
- Fixed or numbered replacement (Participant 1, Participant 2, ...)
- Categorize numbers into ranges, and text into groups or stable labels
- Live preview that matches the real result
- Output to a new sheet, or replace the original values after confirming exactly which columns and rows change
- Rules checked against the current column headers before anything is written
- Predefined and personal templates
- History of runs without any data values
- Help that explains what each method can and cannot undo

How to use:
1. Open the sheet with your data (first row = column headers) and choose Extensions > AnonFlow > Open Anonymization Panel. The sheet is analyzed straight away.
2. Review the detected columns and click Add Suggested Rules, add rules yourself, or apply a template.
3. For each rule choose the column, the method and its options, and click Preview.
4. Choose New sheet (recommended) and click Anonymize Data. With Replace data, check the list of columns and rows that will be overwritten and click Yes, Replace Values.
5. Share only the anonymized data: right-click the anonymized tab and choose Copy to > New spreadsheet.

AnonFlow is free and open source: https://github.com/Primus-Izzy/AnonFlow
```

5. Press **Publish**. Google reviews the listing (and the OAuth verification if needed) and emails
   you the result.

## 7. Releasing updates

```bash
npm test && npm run test:ui
npm run deploy -- release "What changed"
```

Then change the version number on the Marketplace SDK **App Configuration** page and save. Do not
create a new *deployment* for updates; editor add-ons are published by version number.
