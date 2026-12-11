// Builds dist/BreadcrumbBase64.html: a single self-contained file with fflate and the icons inlined.
import { readFileSync, writeFileSync } from "node:fs";
const here = new URL(".", import.meta.url);
const src = readFileSync(new URL("src/app.html", here), "utf8");
const lib = readFileSync(new URL("vendor/fflate.umd.js", here), "utf8");
const licence = readFileSync(new URL("vendor/fflate.LICENSE", here), "utf8").trim();
if (licence.includes("*/")) throw new Error("licence text would break the comment");
const notice = `/*!\n * fflate 0.8.2, https://github.com/101arrowz/fflate (unmodified)\n *\n${licence.split("\n").map((l) => (" * " + l).trimEnd()).join("\n")}\n */\n`;
if (!src.includes("/*FFLATE*/")) throw new Error("placeholder missing");
const svg = readFileSync(new URL("assets/icon.svg", here), "utf8").trim();
const dataPng = (n) => "data:image/png;base64," + readFileSync(new URL(`assets/icon-${n}.png`, here)).toString("base64");
const out = src.replace("/*FFLATE*/", () => notice + lib.replace(/<\/script/gi, "<\\/script"))
  .replaceAll("__ICON_SVG__", "data:image/svg+xml," + encodeURIComponent(svg))
  .replaceAll("__ICON_PNG32__", dataPng(32))
  .replaceAll("__ICON_PNG180__", dataPng(180));
if (/__ICON_/.test(out)) throw new Error("icon placeholder left unreplaced");
writeFileSync(new URL("dist/BreadcrumbBase64.html", here), out);
console.log(`dist/BreadcrumbBase64.html ${out.length} bytes`);
