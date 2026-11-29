# Events

Password-protected event slides and A4 resources, published at https://natchilazarus.github.io/events/mii/.

Run development and update commands from this `mii` folder. The publication workflow is in the repository's `.github/workflows/publish.yml` file. It publishes the contents of `site/` at `/events/mii/`.

The attendee website has exactly two navigation links: **Slides** and **Resources**. It displays the title and original PDF pages. Resources remains blank until documents are added.

## Access and privacy

All PDFs, rendered page images, titles and content manifests are encrypted with AES-256-GCM before publication. The visitor's password derives the key using PBKDF2-SHA256 with 600,000 iterations and a random salt. No password or readable PDF is committed. The unlock key stays in the browser tab's session storage, never the password.

This is browser-side encrypted access, not a server login. Anyone with the shared password can read and save the content. A simple shared password can be guessed; this site is intended for private event sharing, not sensitive personal data.

Robots exclusion and noindex metadata request that search engines omit the site. They are not access controls; encryption protects the documents.

## One-time publication setup

1. In Settings > Secrets and variables > Actions, add a repository secret named `EVENT_PASSWORD` with the event password. Never put it in a source file.
2. In Settings > Pages, select **GitHub Actions** as the publishing source.
3. Run the **Publish private event** workflow. The initial source transfer is temporary; if it has expired, prepare a fresh encrypted update from the same Library file before running.

The workflow downloads the resolved PDF using the maintained Library transfer helper, renders every page, encrypts the original and images, commits only encrypted output, and publishes `dist/`. Raw PDF bytes and temporary images are deleted after processing. Builds verify that the public output contains no plain PDFs, rendered JPEGs, password, or download credentials.

## Updating slides or resources

Ask the assistant to update this repository and provide the new PDF. Keep `site/content/crypto.json` and the `EVENT_PASSWORD` secret unchanged to keep the same password and viewer sessions. Updates preserve the website address.

For a local source, send one JSON object to `node scripts/prepare-update.mjs` through stdin, including `password` and `slides: {title, version, localFile}`. For an authorized Library source, use `transfer` with the complete current transfer object instead of `localFile`. The helper accepts stdin without echoing it in a terminal and writes only an encrypted update plan to `content/update.enc`.

Resources use `resources: [{id, title, version, localFile or transfer}]`. Reuse each resource's `id` to replace it; other resources and the slide deck are preserved. The initial PDF has 31 slides. Its Library identity is `libfile_f9a92f61fc68819180c67b5e6d48bb57`.

Commit the encrypted plan and run publication. Already-applied plans are skipped, so later style-only builds do not need the original download link. The current encrypted originals and images are saved in `site/content/`; previous revisions remain encrypted in Git history.

## Development

Node.js 22 or newer is required; no npm packages are needed. Building PDF content also requires Python 3.10+ and Poppler (`pdfinfo`, `pdftoppm`, `pdftotext`).

Run `npm test` to verify correct-password decryption, wrong-password rejection, tamper detection, context binding and nonce uniqueness. Set `EVENT_PASSWORD` in the local process environment and run `npm run build`, then `npm run preview -- dist`.
