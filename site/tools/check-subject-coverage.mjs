// 科目分類涵蓋率檢查：node site/tools/check-subject-coverage.mjs <課表.json>
// 換學校後，用這個看 school-config.js 的 subjectRules（科目→領域規則表）能歸類多少堂課、哪些課名漏掉，
// 再決定要不要補規則。班會、團體活動、彈性課程這類跨科課程本來就不歸類（會改用教師主科判定），不算缺漏。
import { readFileSync } from "node:fs";
import { SCHOOL_CONFIG } from "../public/school-config.js";

const path = process.argv[2];
if (!path) {
  console.error("用法：node site/tools/check-subject-coverage.mjs <課表.json>");
  process.exit(2);
}
const rules = SCHOOL_CONFIG.subjectRules;
const schedule = JSON.parse(readFileSync(path, "utf8"));

const counts = new Map();
for (const cls of schedule.classes ?? []) {
  for (const day of cls.schedule?.days ?? []) {
    for (const period of day.periods ?? []) for (const entry of period.entries ?? []) counts.set(entry.course, (counts.get(entry.course) ?? 0) + 1);
  }
}
const CROSS_SUBJECT = /班會|團體活動|彈性|自主學習|社團|週會|輔導|專題|多元選修|學習策略/;
let total = 0;
let known = 0;
let cross = 0;
const missing = [];
for (const [course, n] of counts) {
  total += n;
  if (rules.some(([, , pattern]) => pattern.test(course))) known += n;
  else if (CROSS_SUBJECT.test(course)) cross += n;
  else missing.push([course, n]);
}
missing.sort((a, b) => b[1] - a[1]);
const pct = (n) => `${Math.round((n / total) * 100)}%`;
console.log(`課程 ${counts.size} 種、共 ${total} 堂`);
console.log(`  已歸類 ${known} 堂（${pct(known)}）`);
console.log(`  跨科課程 ${cross} 堂（${pct(cross)}，不歸類是正常的）`);
console.log(`  未歸類 ${total - known - cross} 堂（${pct(total - known - cross)}）`);
if (missing.length) {
  console.log("未歸類的課名（前 30，補到 school-config.js 的 subjectRules）：");
  console.log(missing.slice(0, 30).map(([course, n]) => `  ${course}（${n}）`).join("\n"));
}
