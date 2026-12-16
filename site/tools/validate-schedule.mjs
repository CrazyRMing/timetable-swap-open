// 驗證一份課表 JSON 能不能被網站使用：node site/tools/validate-schedule.mjs <課表.json>
// 通過驗證器與正規化才算可用；失敗會逐條列出原因，exit code 為 1。
import { readFileSync } from "node:fs";
import { validateScheduleData, normalizeScheduleData } from "../public/model.js";

const path = process.argv[2];
if (!path) {
  console.error("用法：node site/tools/validate-schedule.mjs <課表.json>");
  process.exit(2);
}
let raw;
try {
  raw = JSON.parse(readFileSync(path, "utf8"));
} catch (error) {
  console.error(`讀不到或不是合法 JSON：${error.message}`);
  process.exit(1);
}
const validation = validateScheduleData(raw);
if (!validation.ok) {
  console.error("未通過驗證：");
  validation.errors.forEach((message) => console.error(`  - ${message}`));
  process.exit(1);
}
const model = normalizeScheduleData(raw);
const weekCalendar = raw.extensions?.weekCalendar?.anchorDate;
console.log(`通過：${validation.counts.classes} 班、${validation.counts.teachers} 位教師、${model.lessons.length} 堂課`);
if (!weekCalendar) console.warn("提醒：缺少 extensions.weekCalendar.anchorDate，單雙週與週次無法計算。");
if (!raw.meta?.term) console.warn("提醒：缺少 meta.term（學期代碼，用來比對安排檔的課表版本）。");
