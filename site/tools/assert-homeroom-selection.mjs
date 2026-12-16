import assert from "node:assert/strict";
import { homeroomTeacherCodes, normalizeScheduleData } from "../public/model.js";

const model = normalizeScheduleData({
  teachers: [
    { label: "A｜甲老師", schedule: { days: [] } },
    { label: "B｜乙老師", schedule: { days: [] } },
    { label: "C｜丙老師", schedule: { days: [] } },
  ],
  classes: [{
    label: "101｜一班",
    schedule: { days: [{ name: "一", periods: [{ period: "第一節", entries: [
      { course: "班會", teacher: "甲老師" },
      { course: "班會", teacher: "乙老師" },
      { course: "化學", teacher: "丙老師" },
    ] }] }] },
  }],
});

assert.deepEqual(homeroomTeacherCodes(model, "101"), ["A", "B"]);
assert.deepEqual(homeroomTeacherCodes(model, "missing"), []);
console.log("HOMEROOM_SELECTION_OK");
