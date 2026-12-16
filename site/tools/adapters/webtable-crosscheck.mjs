// 交叉比對：學校「教師檢視」（webtable-teacher-view-crawl.mjs 的輸出）vs 我們轉出的 schedules.json。
// 用法：node webtable-crosscheck.mjs <教師檢視.json> <schedules.json>
// 輸出：一致格數、「我有學校沒有」、「學校有我沒有」（跨班課程另計）。兩種不一致都不該出現；跨班課程是已知缺口。
import { readFileSync } from "node:fs";

const [viewPath, schedulePath] = process.argv.slice(2);
if (!viewPath || !schedulePath) { console.error("用法：node webtable-crosscheck.mjs <教師檢視.json> <schedules.json>"); process.exit(2); }
// 轉換時可能替班名補了年級（餐旅B → 餐旅一B）：比對前先把「年級字＋英文字母」的年級字拿掉。
const norm = (text) => String(text).replace(/[一二三](?=[A-Z])/g, "");
const view = JSON.parse(readFileSync(viewPath, "utf8"));
const schedule = JSON.parse(readFileSync(schedulePath, "utf8"));
const mine = new Map(schedule.teachers.map((teacher) => [teacher.label.split("｜")[1], teacher.schedule.days.flatMap((day, di) => day.periods.flatMap((period, pi) => period.entries.map((entry) => [di + 1, pi + 1, entry.class, entry.course])))]));
let agree = 0, onlyMine = 0, onlySchool = 0, cross = 0;
for (const teacher of view) {
  const name = teacher.name.replace(/^\S+\s+/, ""); // 「709 王小明」→「王小明」
  const theirs = (teacher.cells ?? []).filter((cell) => cell[2]);
  const lessons = mine.get(name) ?? [];
  for (const [day, period, cls, course] of lessons) {
    if (theirs.some(([d, p, text]) => d === day && p === period && norm(text).includes(norm(cls)) && text.includes(course))) agree += 1;
    else { onlyMine += 1; console.log("我有、學校沒有：", name, day, period, cls, course); }
  }
  for (const [day, period, text] of theirs) {
    if (lessons.some(([d, p, cls, course]) => d === day && p === period && norm(text).includes(norm(cls)) && text.includes(course))) continue;
    if (text.startsWith("跨班課程")) cross += 1;
    else { onlySchool += 1; console.log("學校有、我沒有：", name, day, period, text); }
  }
}
console.log({ 一致格數: agree, 我有學校沒有: onlyMine, 學校有我沒有: onlySchool, 跨班課程: cross });
process.exitCode = onlyMine || onlySchool ? 1 : 0;
