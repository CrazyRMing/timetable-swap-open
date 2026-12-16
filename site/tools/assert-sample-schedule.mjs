// 範本課表自我檢查：通過驗證器與正規化、結構合理，且沒有混入真實教師姓名。
// 給接手改造的人（或 AI agent）：自己產出的 schedules.json 也應該先通過同樣的驗證。
import { readFileSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { validateScheduleData, normalizeScheduleData } from "../public/model.js";

const sample = JSON.parse(readFileSync(new URL("../../docs/sample-schedule.json", import.meta.url), "utf8"));
// 網站內建的範本（會公開部署）要和文件範本完全一樣，才不會有一份沒被檢查到。
assert.ok(isDeepStrictEqual(JSON.parse(readFileSync(new URL("../public/schedules.json", import.meta.url), "utf8")), sample), "site/public/schedules.json 要和 docs/sample-schedule.json 相同");
const validation = validateScheduleData(sample);
assert.ok(validation.ok, `範本未通過驗證：${validation.errors.join(" ")}`);

const model = normalizeScheduleData(sample);
assert.ok(model.classes.length >= 3 && model.teachers.length >= 10 && model.lessons.length > 100, "範本內容太少");
assert.ok(sample.extensions?.weekCalendar?.anchorDate, "範本需有 extensions.weekCalendar（單雙週計算）");

// 同一時段同一位教師不可同時在兩個班上課
for (const teacher of sample.teachers) {
  for (const day of teacher.schedule.days) {
    for (const period of day.periods) assert.ok(period.entries.length <= 1, `${teacher.label} 在${day.name}${period.period}同時有 ${period.entries.length} 堂課`);
  }
}

// 隱私：範本不可含真實課表的教師姓名（真實課表只存在本機，不會進 repo）。
// 真實課表可能在 data/（原型學校）或 site/public/schedules.local.json（導入者）。
for (const realPath of [new URL("../../data/schedules.json", import.meta.url), new URL("../public/schedules.local.json", import.meta.url)].filter(existsSync)) {
  const real = JSON.parse(readFileSync(realPath, "utf8"));
  const names = (real.teachers ?? []).map((teacher) => String(teacher.label ?? "").split("｜")[1]).filter(Boolean);
  const text = JSON.stringify(sample) + readFileSync(new URL("../public/schedules.json", import.meta.url), "utf8");
  const leaked = names.filter((name) => name.length >= 2 && text.includes(name));
  assert.equal(leaked.length, 0, `範本含 ${leaked.length} 個真實教師姓名（不印出姓名，請自行比對）`);
}
console.log(`assert-sample-schedule ok（${validation.counts.classes} 班、${validation.counts.teachers} 位教師、${model.lessons.length} 堂課）`);
