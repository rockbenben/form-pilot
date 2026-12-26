# Importing a resume into a form profile

You can use FormPilot without a resume. Choose **Remember** on a completed
form, or add contact details and custom answers manually.

## Review before saving

1. Choose or drop a PDF or Word file in the first-use popup or the dashboard.
2. In **Review details**, compare the fields with **View extracted text**.
   Correct the profile name and contact details, expand sections to edit entries,
   and remove any information you do not want to reuse. If no fields match,
   enter at least one detail before confirming.
3. **Confirm import** saves a new profile and makes it active. Existing profiles
   are preserved. Cancel or close the review to discard the draft.
4. Return to the web form and choose **Preview and fill** to review the matching fields before applying them.

The extension parses documents locally. The popup hands the file to the
dashboard through a temporary extension channel. The file and the source text
stay in memory. Only confirmed profile fields go into extension storage.
FormPilot JSON backups use a separate, direct restore flow.

## Formats and limits

| File | What is read | What to check |
|---|---|---|
| PDF | Selectable text on up to 50 pages, using bundled PDF.js resources | Columns can interleave. Image-only scans need OCR before import. |
| DOCX | Word document XML, tables, headers and footers | Check the order of table cells and any repeated headers. |
| DOC | Main text of supported Word 97–2003 binary files or HTML exported with a .doc extension | For unsupported encodings or older formats, save a new DOCX copy in Word. |

The file limit is 10 MiB. Extracted text is limited to 250,000 characters and
12,000 lines. Selected DOCX XML parts are limited to 8 MiB in total.
For a protected, unreadable or empty document, try an unlocked copy with
selectable text. An error does not create a profile.

## What to review

- Check names, phone numbers, email addresses and cities. Masked characters
  cannot be recovered. An age alone does not establish a date of birth.
- Chinese and English labels help identify fields. A heading or an unlabelled
  location can be mistaken for a name or omitted.
- Date ranges and headings help group education, employment and projects.
  Check which description belongs to each position, especially in multi-column
  layouts. Skills outside the recognized vocabulary may need manual entry.

## Development

File routing and limits live in `lib/import/import-file.ts`. PDF and Word
readers reconstruct text before `lib/import/resume-extractor.ts` maps it to
profile fields. Add synthetic examples in `tests/lib/import/` when changing
extraction rules. Keep personal documents out of fixtures. Test the packaged
extension with both Latin and Chinese PDFs to exercise the worker, standard
fonts and character maps.
