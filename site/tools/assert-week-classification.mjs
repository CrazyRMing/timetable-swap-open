import assert from "node:assert/strict";
import { findCandidates, lessonKindLabel, lessonsAt, normalizeScheduleData } from "../public/model.js";

const teachers = ["A", "B", "C"].map((code) => ({ label: `${code}｜教師${code}`, schedule: { days: [] } }));
const day = (name, entries) => ({ name, periods: [{ period: "第一節", entries }] });
const lesson = (course, code, weekType) => ({ course, teacher: `教師${code}`, weekType });
const model = normalizeScheduleData({ teachers, classes: [
  { label: "101｜班級甲", schedule: { days: [
    day("一", [lesson("數學", "A", "odd"), lesson("物理", "B", "odd"), lesson("國文", "A", "even")]),
    day("二", [lesson("英文", "C", "even")]),
  ] } },
  { label: "102｜班級乙", schedule: { days: [day("一", [lesson("物理", "B", "odd"), lesson("歷史", "B", "even")])] } },
] });
const at = (code, week) => lessonsAt(model, code, "一", 1, "", week)[0];
assert.ok(at("A", "odd").splitClass);
assert.ok(at("B", "odd").combinedClass);
assert.ok(!at("A", "even").splitClass, "雙週只有國文，應保留一般課資格");
assert.ok(!at("B", "even").running, "雙週只教一班，單週合班不影響這堂課");
const candidates = findCandidates(model, { currentTeacherCode: "A", target: at("A", "even"), advanced: false });
assert.ok(candidates.some((item) => item.type === "調課" && item.teacher.code === "C"));

const mixed = normalizeScheduleData({ teachers, extensions: { weekCalendar: { anchorDate: "2026-11-02", anchorWeek: 1 } }, classes: [
  { label: "101｜班級甲", schedule: { days: [
    day("一", [lesson("數學", "A"), lesson("物理", "B", "odd")]),
    day("二", [lesson("英文", "C", "even")]),
    day("三", [lesson("數學", "A")]),
  ] } },
  { label: "102｜班級乙", schedule: { days: [day("三", [lesson("數學", "A", "even")])] } },
] });
const mixedAt = (code, week) => lessonsAt(mixed, code, "一", 1, "", week);
const [oddMath] = mixedAt("A", "odd");
const [evenMath] = mixedAt("A", "even");
assert.equal(lessonKindLabel(oddMath), "分組");
assert.equal(lessonKindLabel(mixedAt("B", "odd")[0]), "分組");
assert.deepEqual(mixedAt("A", "even").map((item) => item.course), ["數學"]);
assert.deepEqual(mixedAt("B", "even"), []);
assert.equal(lessonKindLabel(evenMath), "", "雙週只有每週數學，不應顯示分組");
assert.equal(oddMath.id, evenMath.id, "同一堂每週課須保留原本的課務識別碼");
assert.equal(lessonKindLabel(lessonsAt(mixed, "A", "一", 1, "2026-11-09")[0]), "", "依日期查雙週也應顯示一般課");
const [oddSolo] = lessonsAt(mixed, "A", "三", 1, "2026-11-04");
assert.ok(!oddSolo.combinedClass && !oddSolo.running, "單週只有一班，不能沿用雙週合班限制");
const evenCombined = lessonsAt(mixed, "A", "三", 1, "2026-11-11");
assert.equal(evenCombined.length, 2);
assert.ok(evenCombined.every((item) => item.combinedClass && item.running));
const [evenEnglish] = lessonsAt(mixed, "C", "二", 1, "", "even");
for (const [target, reciprocal] of [[evenMath, evenEnglish], [evenEnglish, evenMath]]) {
  assert.ok(findCandidates(mixed, { currentTeacherCode: target.teacherCode, target, advanced: false })
    .some((item) => item.type === "調課" && item.reciprocal.id === reciprocal.id), "雙週兩堂一般課可以互調");
}

const candidatesWithLock = (target, key) => findCandidates(mixed, {
  currentTeacherCode: target.teacherCode, target, advanced: false, reserved: new Set([key]),
});
assert.ok(candidatesWithLock(oddMath, "B|二|1").some((item) => item.type === "代課"));
assert.deepEqual(candidatesWithLock(oddMath, "B|一|1"), [], "另一組教師的同節保留也鎖住單週數學");
assert.ok(candidatesWithLock(evenMath, "B|一|1").some((item) => item.type === "調課"), "雙週沒有分組，仍可調課");
assert.deepEqual(candidatesWithLock({ ...evenCombined[0], date: "2026-11-11" }, "class|102|2026-11-11|1"), [], "鎖住合班的另一班也要排除代課");
assert.ok(candidatesWithLock(oddSolo, "class|102|三|1").some((item) => item.type === "代課"), "單週沒有合班，另一班的鎖不影響代課");
const returnLocked = candidatesWithLock(evenEnglish, "class|101|一|1");
assert.ok(returnLocked.some((item) => item.type === "代課"));
assert.ok(!returnLocked.some((item) => item.reciprocal?.id === evenMath.id), "只鎖回補節次時，排除動到那一節的候選");

for (const week of ["odd", "even"]) {
  const peers = findCandidates(model, { currentTeacherCode: "A", target: at("A", week), advanced: false, reserved: new Set(["class|102|一|1"]) });
  assert.equal(peers.some((item) => item.type === "代課"), week === "even", "101 分組與 102 合班的連帶鎖定只在單週生效");
}
