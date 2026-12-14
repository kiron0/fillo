<div align="center">
  <h1>Fillo</h1>
  <p><strong>Fill Google Forms faster with reusable profiles, form-aware presets, and a review-first workflow.</strong></p>
  <p>
    <img src="https://img.shields.io/badge/Chrome-Supported-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome supported" />
    <img src="https://img.shields.io/badge/Firefox-Supported-FF7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white" alt="Firefox supported" />
    <img src="https://img.shields.io/badge/Google%20Forms-Optimized-34A853?style=for-the-badge" alt="Google Forms optimized" />
  </p>
</div>

<p align="center">
  <strong>Fillo</strong> is built specifically for <code>docs.google.com/forms/...</code> and helps you reuse the same answers without repetitive typing.
</p>

## Why **Fillo**

- Scan the active Google Form directly from the popup
- Reuse saved profile values across similar forms
- Review and adjust answers before filling
- Keep everything local in browser extension storage
- Fill fields without auto-submitting the form

## What It Helps With

**Fillo** is useful when you repeatedly fill application forms, registrations, surveys, internship forms, event forms, or other Google Forms that reuse the same personal details.

Instead of typing the same values over and over, you can keep reusable profiles, map them to form fields, and fill supported questions in a few clicks.

## Demo

<p align="center">
  <img src="./public/fillo-demo.gif" alt="Fillo demo" width="400" />
</p>

## How It Works

1. Open a supported Google Form.
2. Launch **Fillo** from the browser extension popup.
3. Let **Fillo** scan the form and detect supported fields.
4. Review the suggested values or choose a saved profile.
5. Fill the form without submitting it.

## Highlights

- Form scanning from the popup
- Reusable profiles for common personal data
- Per-form presets saved locally
- Import and export support from the options page
- Review-first workflow instead of blind autofill
- Lightweight extension experience focused on speed

## Browser Support

- Chrome
- Firefox

## Supported Field Types

- Text inputs
- Textareas
- Radio questions
- Checkboxes
- Dropdowns
- Linear scale questions
- Rating-style questions
- Date fields
- Time fields
- Grid questions

## Privacy

- Opening Fillo on a live HTTPS Google Form loads the form reader for that tab. Review each answer before choosing **Fill form**. The page can read the answers as soon as they are filled. Fillo does not submit the form.
- Profiles, settings, saved forms, and the 25 most recent forms in history are stored locally. Edits to the review can save a copy of profile answers in a preset. Deleting a profile leaves saved forms in place. Use **Delete saved preset** to remove that copy.
- Saved form links omit query strings and fragments. Fillo leaves the detected Google account email consent checkbox out of presets. Older records are filtered when read or exported and cleaned when that collection is saved again.
- Backup files contain unencrypted JSON. Saved forms may contain answers even when profiles are excluded. Clearing local data does not remove downloaded backups.

## Build and verify

Use Bun and Node.js 24. Run these commands from the extension directory.

```sh
bun install --frozen-lockfile
bun run typecheck
bun run test
bun run build:all
```

The production directories are `build-chrome/` and `build-firefox/`. The development commands `bun run dev:chrome` and `bun run dev:firefox` include source maps. Rebuild for production before packaging.

Set `FILLO_FIREFOX_EXTENSION_ID` to the add-on's stable ID before building for signing. The release workflow reads the GitHub repository variable with the same name. A build without an ID is for temporary testing.

Before publishing, test the packages in both browsers with a disposable Google Form. Verify review, exclusions, dropdowns, and section changes. Confirm that cancelling leaves answers untouched and that filling never submits. Test a selective backup restore using a separate browser profile.

## Best For

- Internship and job application forms
- Student registrations
- Event registrations
- Repetitive admin forms
- Any Google Form where the same answers are used often

## License

MIT
