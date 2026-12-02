# Webinar Resources

The resource page is https://natchilazarus.github.io/events/mii/.
Visitors must enter the event password to open the Session 1 and Session 2 resources. There is no slides page or slides navigation.

Prompt previews and the PDF preview are collapsed by default. Every prompt has a copy button. The checklist can be downloaded as its original PDF.

## Publication

The repository workflow in `.github/workflows/publish.yml` publishes `mii/dist` through GitHub Pages. The build exports an encrypted resource manifest, encrypted PDF preview images, encrypted original PDFs, and the page assets. It never publishes plaintext prompts, PDFs, preview images, publisher credentials, or the former slide deck.

The existing `EVENT_PASSWORD` repository secret is used during publication to read the encrypted authoring records and encrypt the visitor manifest. Visitors enter that same password, which derives the decryption key in their browser. The password and key are never included in public files or saved in browser storage. Prompts are rendered only after successful decryption; PDF previews and downloads are decrypted on demand.

## Updating resources

Run commands from this `mii` folder. Keep stable resource IDs when replacing an existing resource so its order is preserved.

Use `node scripts/prepare-update.mjs` with JSON on stdin containing the publisher password and a `resources` array. Supported resource types are a single `prompt` with `text`, a `prompt-set` with a `prompts` array, or a PDF with `localFile` or a complete authorized Library `transfer` object. PDF resources also need an `id` and `title`.

Commit the encrypted `content/update.enc` plan and run publication. Applied updates are retained in the encrypted authoring manifest, so style-only builds do not need the original file transfer. Encrypted visitor files are recreated from those records on each build.

Run `npm test` and `npm run build` before publication. Preparing a new PDF requires Python 3.10+ and Poppler. Prompt-only and style-only updates reuse the saved PDF and preview images.


