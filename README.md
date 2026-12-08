# AnonFlow

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy)

## 1. Summary

AnonFlow is a Google Sheets add-on designed to help users anonymize sensitive data within their spreadsheets. It provides various methods to scramble, hash, or replace identifiable information, making it easier to share data for analysis or testing while maintaining privacy and complying with data protection regulations (e.g., GDPR, HIPAA). This tool is essential for anyone working with sensitive personal or confidential data.

## 2. Core Features

*   **Data Scrambling:**
    *   Randomly reorder data within a column to break direct links to individuals.
*   **Data Hashing:**
    *   Replace sensitive text (e.g., names, email addresses) with irreversible hash values.
*   **Data Masking/Redaction:**
    *   Replace parts of sensitive data with generic characters (e.g., `****-****-1234` for credit card numbers).
*   **Categorical Anonymization:**
    *   Replace specific values with generic categories (e.g., replacing exact ages with age ranges).
*   **New Sheet Generation:**
    *   Generate a new sheet or spreadsheet with the anonymized data, leaving the original data untouched.

## 3. Technical Stack

*   **Backend:** Google Apps Script, utilizing cryptographic functions for hashing and custom algorithms for scrambling and masking.
*   **Frontend:** A sidebar built with HTML Service for selecting anonymization methods and configuring rules.
*   **Data Storage:** The add-on does not store any user data. It processes data directly from the active sheet and outputs to a new sheet.

## 4. Implementation Roadmap

### Phase 1: Basic Scrambling & Masking (MVP)
*   Implement core functionality for scrambling data within a column and basic masking (e.g., redacting parts of a string).
*   Create a simple sidebar UI for selecting columns and anonymization methods.

### Phase 2: Hashing & Categorical Anonymization
*   Add support for hashing sensitive text.
*   Implement categorical anonymization.

### Phase 3: Rule Templates
*   Allow users to save and reuse anonymization rule templates for different types of datasets.

### Phase 4: Automated Anonymization
*   Explore features for automated anonymization of new data added to a sheet.

## 5. Market and Competition

*   **Target Audience:** Data analysts, researchers, HR professionals, and anyone handling sensitive data.
*   **Key Competitors:** Dedicated data anonymization software. Some manual methods or complex formulas are used in Google Sheets.
*   **Competitive Advantage:**
    *   **Privacy-Focused:** Helps users comply with data privacy regulations.
    *   **Simplicity:** Provides a straightforward approach to data anonymization.
    *   **Cost-Effective:** A free alternative to paid data anonymization tools.

## 6. Go-To-Market Strategy

*   **Positioning:** "Protect your data, unlock your insights."
*   **Distribution:** Publish on the Google Workspace Marketplace.
*   **Content:** Create tutorials on data privacy best practices and how AnonFlow can help secure sensitive information.

## 7. Technical Feasibility and Quotas

*   The application is technically feasible using Google Apps Script.
*   **Quotas to consider:**
    *   **Script runtime:** Processing very large datasets could be slow.
*   **Important Considerations:**
    *   True anonymization is complex and depends on the specific use case and data. The add-on will provide tools, but users must understand the limitations.
    *   The add-on will require careful handling of data to ensure no accidental data leakage.
