// End-to-end test: drives dist/BreadcrumbBase64.html in headless Chromium and checks the output
// with independent tools (coreutils base64, Info-ZIP unzip, Python zipfile).
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, rmSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const page_url = "file://" + new URL("../dist/BreadcrumbBase64.html", import.meta.url).pathname;
const work = mkdtempSync(join(process.env.TEST_TMP || tmpdir(), "b64t-"));
const sh = (c, o = {}) => execSync(c, { cwd: work, stdio: ["ignore", "pipe", "pipe"], ...o }).toString();
const sha = (b) => createHash("sha256").update(b).digest("hex");
let failures = 0;
const check = (cond, msg) => { console.log((cond ? "PASS " : "FAIL ") + msg); if (!cond) failures++; };

// ---- test data ----
const src = join(work, "src", "Project Files");
mkdirSync(join(src, "docs", "nested deeper"), { recursive: true });
mkdirSync(join(src, "data"), { recursive: true });
writeFileSync(join(src, "readme.txt"), "Hello\r\nWorld\n".repeat(2000));
writeFileSync(join(src, "docs", "nested deeper", "empty.dat"), "");
writeFileSync(join(src, "data", "random.bin"), randomBytes(300 * 1024));
writeFileSync(join(src, ".DS_Store"), "junk");
const single = join(work, "src", "single.bin");
writeFileSync(single, randomBytes(50 * 1024));

const browser = await chromium.launch();
const ctx = await browser.newContext({ acceptDownloads: true });
const page = await ctx.newPage();
page.on("pageerror", (e) => { console.log("PAGE ERROR", e.message); failures++; });
await page.goto(page_url);

async function encode({ limit, level, wrap, tag, mime = false, name }) {
  await page.click("#clearSel").catch(() => {});
  await page.setInputFiles("#folderInput", src);
  await page.setInputFiles("#fileInput", single);
  // Playwright's file chooser mishandles non-ASCII names, so this file and a system file arrive by a simulated drop.
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["Unicode name \u2713\n"], "café – résumé.txt", { lastModified: Date.UTC(2020, 5, 1) }));
    dt.items.add(new File(["junk"], "Thumbs.db"));
    document.getElementById("dropEnc").dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => document.getElementById("selList").innerText.includes("résumé"));
  await page.fill("#archiveName", name || "Test Archive " + tag);
  await page.setChecked("#mime", mime);
  await page.selectOption("#partPreset", "custom");
  await page.fill("#customVal", String(limit));
  await page.selectOption("#customUnit", "1");
  await page.selectOption("#compression", String(level));
  if (!mime) await page.selectOption("#wrap", String(wrap));
  await page.click("#encodeBtn");
  await page.waitForSelector("#encResult:not([hidden])", { timeout: 60000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#saveBundle")]);
  const out = join(work, "out-" + tag); mkdirSync(out);
  await dl.saveAs(join(out, "bundle.zip"));
  sh(`unzip -q bundle.zip && rm bundle.zip`, { cwd: out });
  return out;
}

function verify(out, { limit, wrap, tag, mime = false, name, onePart = false }) {
  name = name || `Test Archive ${tag}`;
  const manifest = JSON.parse(readFileSync(join(out, `${name}.manifest.json`), "utf8"));
  const parts = readdirSync(out).filter((f) => f.endsWith(".b64")).sort();
  check(parts.length === manifest.parts.length && (onePart ? parts.length === 1 : parts.length > 1), `[${tag}] ${parts.length} parts, matches manifest`);
  let ok = true, full = true, linesOk = true, hashOk = true;
  parts.forEach((p, i) => {
    const b = readFileSync(join(out, p));
    if (b.length > limit) ok = false;
    if (i < parts.length - 1 && b.length < limit - (wrap ? wrap + 2 : 4)) full = false;
    if (mime && i === 0 && !b.toString().startsWith("MIME-Version: 1.0\r\n")) linesOk = false;
    if (sha(b) !== manifest.parts[i].sha256) hashOk = false;
    if (wrap) { const t = mime && i === 0 ? b.toString().split("\r\n\r\n")[1] : b.toString(); if (!t.endsWith("\r\n") || t.split("\r\n").some((l) => l.length > wrap)) linesOk = false; }
    else if (/\s/.test(b.toString())) linesOk = false;
  });
  check(ok, `[${tag}] every part is at most ${limit} bytes`);
  check(full, `[${tag}] parts other than the last are filled close to the limit`);
  check(hashOk, `[${tag}] part SHA-256 values match manifest`);
  check(linesOk, `[${tag}] line wrapping is as configured (${wrap || "none"})`);
  // Independent reassembly with the exact Terminal command from the generated README
  const readme0 = readFileSync(join(out, `${name}.README.txt`), "utf8");
  const catCmd = readme0.split("\r\n").find((l) => l.startsWith("  cat ")).trim();
  sh(catCmd, { cwd: out, shell: "/bin/bash" });
  if (mime) {
    // WinZip route: join the parts, then read it as a MIME message (Python's email parser as a stand-in for WinZip)
    sh(`cat '${name}'.part*.b64 > joined.b64 && python3 -I -c "import email,sys,hashlib; m=email.message_from_binary_file(open('joined.b64','rb')); print(m.get_filename()); print(hashlib.sha256(m.get_payload(decode=True)).hexdigest())" > mime.out`, { cwd: out, shell: "/bin/bash" });
    const [fn, h] = readFileSync(join(out, "mime.out"), "utf8").trim().split("\n");
    check(fn === `${name}.zip` && h === manifest.archive.sha256, `[${tag}] joined parts parse as MIME with filename "${fn}" and correct content`);
    // PowerShell route: same header-stripping regex, run in Python
    const ps = readme0.split("\r\n").find((l) => l.includes("-replace"));
    const rx = ps.match(/-replace '(.*?)', ''/)[1];
    writeFileSync(join(out, "rx.txt"), rx);
    sh(`python3 -I -c "import re,base64,hashlib,glob; s=''.join(open(f,newline='').read() for f in sorted(glob.glob('*.part*.b64'))); s=re.sub(open('rx.txt').read(),'',s,count=1); print(hashlib.sha256(base64.b64decode(s)).hexdigest())" > ps.out`, { cwd: out, shell: "/bin/bash" });
    check(readFileSync(join(out, "ps.out"), "utf8").trim() === manifest.archive.sha256, `[${tag}] PowerShell header-strip and decode logic gives the correct ZIP`);
  }
  const zip = readFileSync(join(out, `${name}.zip`));
  check(sha(zip) === manifest.archive.sha256, `[${tag}] reassembled ZIP SHA-256 matches manifest`);
  check(sh(`unzip -t '${name}.zip'`, { cwd: out }).includes("No errors detected"), `[${tag}] unzip -t reports no errors`);
  sh(`python3 -I -c "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])" '${name}.zip' x`, { cwd: out });
  const diff = sh(`diff -r -x .DS_Store '${src}' 'x/Project Files' 2>&1 || true`, { cwd: out });
  check(diff === "", `[${tag}] extracted folder tree identical to source` + (diff ? ": " + diff : ""));
  const listing = sh(`unzip -Z1 '${name}.zip'`, { cwd: out });
  check(!/DS_Store|Thumbs\.db/.test(listing), `[${tag}] system files left out`);
  check(readFileSync(join(out, "x", "café – résumé.txt"), "utf8") === "Unicode name \u2713\n", `[${tag}] Unicode file name and content round-trip`);
  check(sha(readFileSync(join(out, "x", "single.bin"))) === sha(readFileSync(single)), `[${tag}] loose file round-trips`);
  // Per-part independent decoding gives the declared byte range
  if (parts.length > 1) {
    const p3 = Buffer.from(readFileSync(join(out, parts[1])).toString().replace(/\s/g, ""), "base64");
    const m3 = manifest.parts[1];
    check(p3.equals(zip.subarray(m3.decodedOffset, m3.decodedOffset + m3.decodedSize)), `[${tag}] a single part decodes to its declared byte range`);
  }
  const readme = readFileSync(join(out, `${name}.README.txt`), "utf8");
  check(readme.includes(manifest.archive.sha256) && readme.includes("FromBase64String"), `[${tag}] README has hash and Windows instructions`);
  return { manifest, parts, zip, name };
}

async function decodeWith(out, files) {
  await page.click("#tabDec");
  await page.click("#clearDec").catch(() => {});
  await page.setInputFiles("#decInput", files.map((f) => join(out, f)));
  await page.waitForFunction(() => { const t = document.getElementById("decStatus").textContent; return t && !/Checking/.test(t); });
  await page.waitForTimeout(300);
  return page.textContent("#decStatus");
}

let st, dl;
// A: deflate, 64 KB, no wrap
const outA = await encode({ limit: 65536, level: 6, wrap: 0, tag: "A" });
const A = verify(outA, { limit: 65536, wrap: 0, tag: "A" });
// B: store, 20 KB, wrapped
const outB = await encode({ limit: 20000, level: 0, wrap: 76, tag: "B" });
const B = verify(outB, { limit: 20000, wrap: 76, tag: "B" });

// C: one part, MIME, long name with commas (as in the user's test)
const nameC = "Identity, IGA and Application Ownership Model";
const outC = await encode({ limit: 10 * 1024 * 1024, level: 6, wrap: 76, tag: "C", mime: true, name: nameC });
verify(outC, { limit: 10 * 1024 * 1024, wrap: 76, tag: "C", mime: true, name: nameC, onePart: true });
// D: several parts, MIME
const outD = await encode({ limit: 30000, level: 6, wrap: 76, tag: "D", mime: true });
const D = verify(outD, { limit: 30000, wrap: 76, tag: "D", mime: true });
st = await decodeWith(outD, [...D.parts, `${D.name}.manifest.json`]);
check(/All \d+ parts are present/.test(st), "[decode] MIME parts verified");
[dl] = await Promise.all([page.waitForEvent("download"), page.click("#rebuildBtn")]);
await dl.saveAs(join(work, "rebuiltD.zip"));
check(sha(readFileSync(join(work, "rebuiltD.zip"))) === D.manifest.archive.sha256, "[decode] MIME parts rebuild matches");

// Decode: all parts present
st = await decodeWith(outA, [...A.parts, `${A.name}.manifest.json`]);
check(/All \d+ parts are present/.test(st), "[decode] all parts verified");
[dl] = await Promise.all([page.waitForEvent("download"), page.click("#rebuildBtn")]);
await dl.saveAs(join(work, "rebuilt.zip"));
check(sha(readFileSync(join(work, "rebuilt.zip"))) === A.manifest.archive.sha256 && dl.suggestedFilename() === `${A.name}.zip`, "[decode] rebuilt ZIP matches and is named from manifest");

// Decode: missing part 2
st = await decodeWith(outA, [...A.parts.filter((_, i) => i !== 1), `${A.name}.manifest.json`]);
check(st.includes("1 of") && st.includes(A.parts[1]) && await page.isDisabled("#rebuildBtn"), "[decode] missing part named, rebuild blocked");

// Decode: corrupted part 3 (same size, one character changed)
const bad = join(outB, B.parts[2]); const t = readFileSync(bad, "utf8");
writeFileSync(join(outB, "tmp"), t); writeFileSync(bad, (t[0] === "A" ? "B" : "A") + t.slice(1));
st = await decodeWith(outB, [...B.parts, `${B.name}.manifest.json`]);
check(st.includes(B.parts[2]), "[decode] damaged part detected by checksum");
writeFileSync(bad, readFileSync(join(outB, "tmp")));

// Decode: wrapped parts, no manifest
st = await decodeWith(outB, B.parts);
check(/No manifest/.test(st), "[decode] works without manifest, with warning");
[dl] = await Promise.all([page.waitForEvent("download"), page.click("#rebuildBtn")]);
await dl.saveAs(join(work, "rebuiltB.zip"));
check(sha(readFileSync(join(work, "rebuiltB.zip"))) === B.manifest.archive.sha256, "[decode] no-manifest rebuild matches");

// JS SHA-256 fallback agrees with Node
const lens = [0, 1, 55, 56, 63, 64, 65, 1000, 123457];
let shaOk = true;
for (const n of lens) {
  const buf = randomBytes(n);
  const h = await page.evaluate((a) => window.__breadcrumbBase64.sha256js(new Uint8Array(a)), [...buf]);
  if (h !== sha(buf)) { shaOk = false; console.log("sha mismatch at", n); }
}
check(shaOk, "SHA-256 JavaScript fallback matches Node crypto");

// Too-small limit rejected
await page.click("#tabEnc");
await page.fill("#customVal", "100"); await page.click("#encodeBtn");
check((await page.textContent("#encStatus")).includes("at least"), "part size below 1 KB rejected");

await browser.close();
rmSync(work, { recursive: true, force: true });
console.log(failures ? `\n${failures} FAILURE(S)` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
