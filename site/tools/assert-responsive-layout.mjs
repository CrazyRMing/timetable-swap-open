import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../public/style.css", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const tabletRules = source.match(/@media \(max-width: 900px\) \{([^}]|\}(?!\s*\}))*\}/)?.[0] ?? "";
const phoneRules = source.match(/@media \(max-width: 620px\) \{([^}]|\}(?!\s*\}))*\}/g) ?? [];

const checks = [
  ["iPad／平板日期與節次安全分欄", tabletRules.includes("grid-template-columns: repeat(2, minmax(0, 1fr));") && tabletRules.includes('"start-date start-period"')],
  ["欄位允許縮小不溢出", source.includes(".control-grid > .field { min-width: 0; }") && source.includes(".control-grid > .field input, .control-grid > .field select { max-width: 100%; }")],
  ["手機回到單欄避免日期輸入穿模", phoneRules.some((rule) => rule.includes("grid-template-columns: minmax(0, 1fr);") && rule.includes('"start-date"'))],
  ["表單保留原生日期輸入與四個獨立欄位", html.match(/id="(?:startDate|startPeriod|endDate|endPeriod)"/g)?.length === 4],
  ["首屏不顯示已移除的教師範圍說明", !html.includes("teacherAccessStatus") && !html.includes("目前教師預設顯示共備社群教師") && !app.includes("teacherAccessStatus")],
];

const failed = checks.filter(([, passed]) => !passed);
for (const [label, passed] of checks) console.log(`${passed ? "PASS" : "FAIL"} ${label}`);
if (failed.length) process.exit(1);
console.log("RESPONSIVE_LAYOUT_OK");
