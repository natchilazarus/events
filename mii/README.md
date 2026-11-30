# Webinar Resources

The public resource page is https://natchilazarus.github.io/events/mii/.
It opens directly to the Session 1 and Session 2 resources without a visitor password. There is no slides page or slides navigation.

Prompt previews and the PDF preview are collapsed by default. Every prompt has a copy button. The checklist can be downloaded as its original PDF.

## Publication

The repository workflow in `.github/workflows/publish.yml` publishes `mii/dist` through GitHub Pages. The build explicitly exports the approved resources, their PDF preview images, the original resource PDFs, and the page assets. It does not publish encrypted source files, publisher credentials, or the former slide deck.

The existing `EVENT_PASSWORD` repository secret is used only during publication to read the encrypted authoring records. It is not needed by visitors and is never included in the public files.

## Updating resources

Run commands from this `mii` folder. Keep stable resource IDs when replacing an existing resource so its order is preserved.

Use `node scripts/prepare-update.mjs` with JSON on stdin containing the publisher password and a `resources` array. Supported resource types are a single `prompt` with `text`, a `prompt-set` with a `prompts` array, or a PDF with `localFile` or a complete authorized Library `transfer` object. PDF resources also need an `id` and `title`.

Commit the encrypted `content/update.enc` plan and run publication. Applied updates are retained in the encrypted authoring manifest, so style-only builds do not need the original file transfer. Public resource files are recreated from those records on each build.

Run `npm test` and `npm run build` before publication. Preparing a new PDF requires Python 3.10+ and Poppler. Prompt-only and style-only updates reuse the saved PDF and preview images.

