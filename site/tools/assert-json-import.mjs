import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeScheduleData, validateScheduleData } from "../public/model.js";

const raw = JSON.parse(await readFile(new URL("../public/schedules.json", import.meta.url), "utf8"));
const valid = validateScheduleData(raw);
assert.equal(valid.ok, true, valid.errors?.join(" "));
assert.ok(valid.counts.entries > 0);
const model = normalizeScheduleData(raw);
assert.ok(model.classes.length > 0);
assert.ok(model.teachers.length > 0);
assert.ok(model.lessons.length > 0);
assert.equal(validateScheduleData({}).ok, false);
for (const malformed of [
  { ...raw, classes: {} },
  { ...raw, teachers: "教師A" },
  { ...raw, classes: [{ schedule: { days: {} } }] },
  { ...raw, teachers: [{ schedule: { days: [{ periods: {} }] } }] },
  { ...raw, extensions: { saturday: { classSchedules: [{ dates: {} }] } } },
]) {
  assert.equal(validateScheduleData(malformed).ok, false, "錯誤的課表結構應回報驗證失敗");
}
assert.equal(validateScheduleData({ classes: [null], teachers: [] }).ok, false);
assert.equal(validateScheduleData({
  classes: [{ schedule: { days: [{ periods: [{ entries: [{}] }] }] } }],
  teachers: [{ schedule: { days: [] } }],
}).ok, false);
assert.equal(validateScheduleData({
  classes: [{ schedule: { days: [] } }],
  teachers: [{ schedule: { days: [] } }],
  extensions: { saturday: { classSchedules: {} } },
}).ok, false);
assert.equal(validateScheduleData({
  classes: [{ schedule: { days: [] } }],
  teachers: [{ schedule: { days: [] } }],
  extensions: { eighthPeriod: { teacherCodeAliases: {} } },
}).ok, false);
assert.equal(validateScheduleData({
  classes: [{ schedule: { days: [] } }],
  teachers: [{ schedule: { days: [] } }],
  extensions: { saturday: { classSchedules: [{ dates: [{ periods: [{ entries: {} }] }] }] } },
}).ok, false);
console.log("JSON_IMPORT_OK");
