# BreadcrumbBase64

Send files over connections that only carry text, or only carry small pieces. BreadcrumbBase64 packs files and folders into a standard ZIP, encodes it as Base64 and splits it into parts no larger than a size you choose. At the other end it checks every part, names any that are missing or damaged, and rebuilds the ZIP.

**Use it online:** https://timhayward.github.io/BreadcrumbBase64/

Or download the single HTML file, `dist/BreadcrumbBase64.html`, and open it locally. There is nothing to install and it works offline in Edge, Chrome, Safari and Firefox on Windows and macOS. Nothing is uploaded anywhere.

## Encoding

1. Drag files and folders onto the page, or use **Add files** or **Add folder**.
2. Choose the maximum part size (256 KB to 10 MB, or a custom value). The limit applies to each encoded part file, including line breaks. 1 KB is 1,024 bytes.
3. Choose **Encode and split**, then **Save all to a folder** (Edge and Chrome) or **Download all as one .zip**.

The output for an archive called `Report` is:

| File | Purpose |
|---|---|
| `Report.part001.b64`, `Report.part002.b64`, … | The Base64 parts. Each is at most the chosen size. |
| `Report.manifest.json` | Part order, sizes and SHA-256 checksums for each part and for the ZIP. |
| `Report.README.txt` | How to rebuild the ZIP with this page, WinZip, PowerShell or Terminal. |

### Settings

| Setting | Default | Notes |
|---|---|---|
| WinZip | On | Puts a MIME header at the start of part 1 so WinZip shows the real file name, and adds line breaks every 76 characters (which MIME requires). |
| Line breaks | None | Only used when the WinZip setting is off. |
| Compression | Deflate | Store is faster for files that are already compressed. |
| Leave out system files | On | `.DS_Store`, `Thumbs.db`, `desktop.ini`, `__MACOSX`. |

## Decoding

- **BreadcrumbBase64:** open the **Decode** tab and add the parts with the manifest. Missing or damaged parts are listed by name so only those need sending again.
- **WinZip:** a single part opens directly. WinZip cannot open several parts separately, so join them first with the `copy /b` command in the generated README, then open the joined `.b64` file.
- **PowerShell or Terminal:** the generated README gives the exact commands. Both remove the MIME header and check the SHA-256 checksum.

## Limits

- Input up to about 2 GB. The browser holds the archive in memory, and ZIP64 (archives over 4 GB) is not written.
- File dates are kept within 1980 to 2099, the range the ZIP format supports.

## Development

No dependencies beyond Node.js. The end-to-end test needs Playwright with Chromium, plus `unzip` and Python 3.

```bash
npm run icons   # redraws assets/ (icon.svg and PNGs)
npm run build   # writes dist/BreadcrumbBase64.html with fflate and the icons inlined
npm test        # builds, then runs the end-to-end test
```

| Path | Contents |
|---|---|
| `src/app.html` | Page source |
| `build.mjs` | Inlines `vendor/fflate.umd.js`, its licence and the icons |
| `scripts/make-icons.mjs` | Draws the Breadcrumb crumb-trail icon |
| `.github/workflows/pages.yml` | Publishes the built page to GitHub Pages on every push to `main` |
| `tests/e2e.mjs` | Encodes and decodes in headless Chromium, then checks the output with `base64`, `unzip` and Python's `zipfile` and `email` modules |

## Licence

MIT. See [LICENSE](LICENSE). Third-party components are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
