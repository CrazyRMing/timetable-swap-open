import assert from "node:assert/strict";
import { findCandidates } from "../public/model.js";
import { SCHOOL_CONFIG } from "../public/school-config.js";

// 測規則本身，不測各校設定：固定成「第八節是輔導課、不開放混調」。
Object.assign(SCHOOL_CONFIG, { tutoringPeriods: [8], allowMixedSwap: false });

const teachers = [
  { code: "A", name: "甲老師" },
  { code: "B", name: "乙老師" },
];
const lesson = (classCode, day, period, course) => ({
  id: `${classCode}-${day}-${period}-${course}`,
  classCode,
  teacherCode: "B",
  teacherName: "乙老師",
  course,
  day,
  period,
  date: "",
  weekType: "",
  running: false,
});
const sameClassPeriod1 = lesson("C", "二", 1, "國文");
const sameClassPeriod8 = lesson("C", "二", 8, "數學");
const otherClassPeriod1 = lesson("D", "二", 1, "物理");
const model = {
  teachers,
  teacherSlots: new Map(),
  dateSpecificTeacherSlots: new Map(),
  lessonsByClass: new Map([["C", [sameClassPeriod1, sameClassPeriod8]]]),
  lessonsByTeacher: new Map([["B", [sameClassPeriod1, sameClassPeriod8, otherClassPeriod1]]]),
};
const baseOptions = {
  model,
  currentTeacherCode: "A",
  teacherFilter: new Set(["B"]),
  exchangeDays: new Set(["一", "二"]),
  reserved: new Set(),
  advanced: false,
};

const eighthPeriod = findCandidates(model, {
  ...baseOptions,
  target: { id: "target-8", classCode: "C", teacherCode: "A", day: "一", period: 8, date: "", running: false },
});
assert.ok(eighthPeriod.some((candidate) => candidate.type === "調課" && candidate.reciprocal.period === 8));
assert.ok(eighthPeriod.some((candidate) => candidate.type === "互代" && candidate.reciprocal.period === 1));
assert.equal(eighthPeriod.some((candidate) => candidate.type === "調課" && candidate.reciprocal.period === 1), false);

const seventhPeriod = findCandidates(model, {
  ...baseOptions,
  target: { id: "target-7", classCode: "C", teacherCode: "A", day: "一", period: 7, date: "", running: false },
});
assert.equal(seventhPeriod.some((candidate) => candidate.type === "調課" && candidate.reciprocal.period === 8), false);
assert.ok(seventhPeriod.some((candidate) => candidate.type === "互代" && candidate.reciprocal.period === 8));

console.log("PERIOD_BOUNDARY_OK");
