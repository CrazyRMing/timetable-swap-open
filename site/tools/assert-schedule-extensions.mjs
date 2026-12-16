import assert from "node:assert/strict";
import { findCandidates, lessonsAt, normalizeScheduleData, validateScheduleData } from "../public/model.js";

const date = "2026-12-05";
const period = (teacherCode) => ({ period: "第一節", entries: [{ course: "數學", teacherCode }] });
const raw = {
  teachers: ["A", "B"].map((code) => ({ label: `${code}｜教師${code}`, schedule: { days: [] } })),
  classes: ["101", "102"].map((code) => ({ label: `${code}｜班級${code}`, schedule: { days: [] } })),
  extensions: { saturday: { classSchedules: [
    { classCode: "101", dates: [{ date, periods: [period("A")] }, { date: "2026-12-12", periods: [period("B")] }] },
    { classCode: "102", dates: [{ date, periods: [period("A")] }] },
  ] } },
};
assert.equal(validateScheduleData(raw).counts.entries, 3);
const model = normalizeScheduleData(raw);
const combined = lessonsAt(model, "A", "六", 1, date);
assert.equal(combined.length, 2);
assert.ok(combined.every((lesson) => lesson.combinedClass && lesson.running), "指定日期的合班課也只能代課");
assert.deepEqual(findCandidates(model, { currentTeacherCode: "A", target: combined[0] }).map((item) => item.type), ["代課"]);
assert.ok(!lessonsAt(model, "B", "六", 1, "2026-12-12")[0].combinedClass);

for (const extensions of [
  { saturday: { ...raw.extensions.saturday, teacherSchedules: {} } },
  { saturday: { ...raw.extensions.saturday, teacherSchedules: [null] } },
  { ...raw.extensions, eighthPeriod: { openDates: {} } },
]) {
  assert.equal(validateScheduleData({ ...raw, extensions }).ok, false);
}
