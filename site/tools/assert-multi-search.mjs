import assert from "node:assert/strict";
import { enumerateMultiChains, lessonsAt, normalizeScheduleData } from "../public/model.js";

const extras = Array.from({ length: 20 }, (_, index) => `X${index}`);
const day = (name, teacher) => ({ name, periods: [{ period: "第一節", entries: [{ course: "數學", teacher }] }] });
const cls = (code, ...days) => ({ label: `${code}｜班級${code}`, schedule: { days } });
const model = normalizeScheduleData({
  teachers: ["A", "B", "C", ...extras].map((code) => ({ label: `${code}｜${code}`, schedule: { days: [] } })),
  classes: [
    cls("101", day("一", "A"), day("二", "B")),
    cls("102", day("一", "B"), day("三", "C")),
    ...extras.map((code, index) => cls(String(110 + index), day("一", code))),
  ],
});
const target = { ...lessonsAt(model, "A", "一", 1)[0], date: "2026-11-30" };
const options = { target, currentTeacherCode: "A", teacherFilter: new Set(["B"]) };
const slots = model.teacherSlots;
let unrelatedReads = 0;
model.teacherSlots = { get(key) {
  if (key.startsWith("X")) unrelatedReads++;
  return slots.get(key);
} };
const result = enumerateMultiChains(model, options);
assert.deepEqual(result[3].plans.map((plan) => plan.teacherCodes), [["A", "C", "B"]]);
assert.equal(result[4].totalCount + result[5].totalCount, 0);
for (const key of ["B|一|1", "B|2026-11-30|1", "C|一|1", "C|2026-11-30|1"]) {
  assert.equal(enumerateMultiChains(model, { ...options, reserved: new Set([key]) })[3].totalCount, 0);
}
assert.equal(enumerateMultiChains(model, { ...options, reserved: new Set(["B|2026-12-07|1"]) })[3].totalCount, 1);
assert.equal(unrelatedReads, 0, "沒有同班回補課的教師不必搜尋其釋放鏈");
