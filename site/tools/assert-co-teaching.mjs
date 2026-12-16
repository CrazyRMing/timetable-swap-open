import assert from "node:assert/strict";
import { findCandidates, lessonDisplay, lessonsAt, normalizeScheduleData } from "../public/model.js";

const raw = {
  meta: { term: "test" },
  teachers: [
    { label: "A｜甲老師", schedule: { days: [] } },
    { label: "B｜乙老師", schedule: { days: [] } },
    { label: "C｜丙老師", schedule: { days: [] } },
  ],
  classes: [
    {
      label: "101｜一班",
      schedule: {
        days: [
          { name: "一", periods: [{ period: "第一節", entries: [
            { course: "協同化學", teacher: "甲老師" },
            { course: "協同化學", teacher: "乙老師" },
          ] }] },
          { name: "二", periods: [{ period: "第一節", entries: [
            { course: "協同化學", teacher: "丙老師" },
          ] }] },
        ],
      },
    },
  ],
};

const model = normalizeScheduleData(raw);
const target = lessonsAt(model, "A", "一", 1)[0];
assert.equal(target.coTeaching, true);
assert.deepEqual(target.coTeachingTeacherCodes, ["A", "B"]);
assert.match(lessonDisplay(target)[3], /^協同：/);

const runningRaw = structuredClone(raw);
for (const entry of runningRaw.classes[0].schedule.days[0].periods[0].entries) entry.course = "本土語-客語海陸";
const runningModel = normalizeScheduleData(runningRaw);
const runningTarget = lessonsAt(runningModel, "A", "一", 1)[0];
assert.equal(runningTarget.running, true);
assert.equal(runningTarget.coTeaching, undefined);

const available = findCandidates(model, {
  currentTeacherCode: "A",
  target,
  teacherFilter: new Set(["A", "B", "C"]),
  exchangeDays: new Set(["一", "二"]),
  advanced: false,
});
assert.ok(available.some((candidate) => candidate.type === "調課" && candidate.teacher.code === "C"));
assert.ok(available.some((candidate) => candidate.type === "代課" && candidate.teacher.code === "C"));

const blockedRaw = structuredClone(raw);
blockedRaw.teachers.push({ label: "D｜丁老師", schedule: { days: [] } });
blockedRaw.classes.push({
  label: "102｜二班",
  schedule: {
    days: [{ name: "二", periods: [{ period: "第一節", entries: [{ course: "普通化學", teacher: "乙老師" }] }] }],
  },
});
const blockedModel = normalizeScheduleData(blockedRaw);
const blockedTarget = lessonsAt(blockedModel, "A", "一", 1)[0];
const blockedCandidates = findCandidates(blockedModel, {
  currentTeacherCode: "A",
  target: blockedTarget,
  teacherFilter: new Set(["A", "B", "C", "D"]),
  exchangeDays: new Set(["一", "二"]),
  advanced: false,
});
assert.equal(blockedCandidates.some((candidate) => candidate.type === "調課" && candidate.teacher.code === "C"), false);
assert.ok(blockedCandidates.some((candidate) => candidate.type === "代課" && candidate.teacher.code === "C"));

console.log("co-teaching checks passed");
