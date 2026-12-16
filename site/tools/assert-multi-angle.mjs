import assert from "node:assert/strict";
import { enumerateMultiChains, findCandidates, materializeMultiPlan } from "../public/model.js";

const teacherCodes = ["A", "B", "C", "D", "E", "F"];
const teachers = teacherCodes.map((code) => ({ code, name: `${code}老師` }));
const lessons = [];
const lesson = (teacherCode, classCode, day, period, course = "課程") => {
  const item = {
    id: `${teacherCode}-${classCode}-${day}-${period}`,
    classCode,
    teacherCode,
    teacherName: `${teacherCode}老師`,
    course,
    day,
    period,
    date: "",
    weekType: "",
    running: false,
  };
  lessons.push(item);
  return item;
};

// A 要處理一A；B 的一A 先由 C 釋放，C 的一C 再由 D 釋放，D 的一D 再由 E 釋放。
const target = lesson("A", "A", "一", 1, "目標課");
const bAtTarget = lesson("B", "A", "一", 1, "B課");
const bReturn = lesson("B", "A", "二", 1, "B回補");
const cAtTarget = lesson("C", "C", "一", 1, "C課");
const cReturn = lesson("C", "A", "三", 1, "C回補");
const dAtTarget = lesson("D", "D", "一", 1, "D課");
const dReturn = lesson("D", "C", "四", 1, "D回補");
const eReturn = lesson("E", "D", "五", 1, "E回補");
const fAlternativeReturn = lesson("F", "D", "三", 1, "F替代回補");
const byTeacher = new Map(teacherCodes.map((code) => [code, lessons.filter((item) => item.teacherCode === code)]));
const teacherSlots = new Map(lessons.map((item) => [`${item.teacherCode}|${item.day}|${item.period}`, [item]]));
const model = {
  teachers,
  lessons,
  teacherSlots,
  dateSpecificTeacherSlots: new Map(),
  lessonsByTeacher: byTeacher,
  lessonsByClass: new Map(),
};
for (const item of lessons) {
  const values = model.lessonsByClass.get(item.classCode) ?? [];
  values.push(item);
  model.lessonsByClass.set(item.classCode, values);
}

const options = {
  currentTeacherCode: "A",
  target,
  teacherFilter: new Set(teacherCodes),
  exchangeDays: new Set(["一", "二", "三", "四", "五"]),
  reserved: new Set(),
  maxTeachers: 5,
  maxDepth: 4,
};
const result = enumerateMultiChains(model, options);
const datedOptions = { ...options, target: { ...target, date: "2026-11-30" } };
assert.ok(enumerateMultiChains(model, datedOptions)[4].totalCount > 0);
for (const slot of ["B|一|1", "B|2026-11-30|1", "C|一|1"]) {
  const locked = enumerateMultiChains(model, { ...datedOptions, reserved: new Set([slot]) });
  assert.equal(locked[4].totalCount, 0, `已鎖定的節次不能透過多角調釋放：${slot}`);
}
assert.equal(result[3].plans.length, 0, "沒有足夠釋放鏈時不應產生3角調");
assert.equal(result[4].plans.length, 2, "4角調應涵蓋同層替代選項");
assert.equal(result[5].plans.length, 2, "D 無法協助時，應能列出同層替代教師 F");
assert.equal(result[4].firstAdjustments.length, 1);
assert.equal(result[5].firstAdjustments.length, 1);
assert.equal(result[5].firstAdjustments[0].directChildCount, 1);
assert.equal(result[5].firstAdjustments[0].descendantCount, 2);
assert.equal(new Set(result[5].plans.map((item) => item.legs.map((leg) => `${leg.fromTeacherCode}:${leg.toTeacherCode}:${leg.fromLesson.id}:${leg.toLesson.id}`).join(";"))).size, result[5].plans.length, "完整方案不得重複");

const boundaryResult = enumerateMultiChains(model, {
  ...options,
  target: { ...target, period: 8 },
});
assert.equal(boundaryResult[4].plans.length + boundaryResult[5].plans.length, 0, "第8節與第1節不得進入多角調");

const runningResult = enumerateMultiChains(model, {
  ...options,
  target: { ...target, running: true },
});
assert.equal(runningResult[3].plans.length + runningResult[4].plans.length + runningResult[5].plans.length, 0, "跑班不得進入多角調");

const lazyResult = enumerateMultiChains(model, {
  ...options,
  angles: [4, 5],
  materializePlans: false,
});
assert.equal(lazyResult[4].plans.length, 0, "逐層模式不應預先建立完整方案陣列");
assert.equal(lazyResult[4].totalCount, 2, "逐層模式仍應計算包含同層替代的完整方案數量");
const lazyRoot = lazyResult[4].firstAdjustments[0];
const firstHelper = lazyRoot.tree.children[0];
const terminalHelpers = firstHelper.children.children;
const secondHelper = terminalHelpers[0];
const materialized = materializeMultiPlan(lazyRoot, [firstHelper.key, secondHelper.key]);
assert.equal(materialized?.legs.length, 3, "選完逐層選項後應能組成完整4角調");
assert.equal(materialized?.chain[0].fromTeacherCode, "C", "顯示鏈應從第一層協助教師開始");
assert.ok(materialized?.legs.every((leg) => "fromDate" in leg && "toDate" in leg && "adjustmentDate" in leg), "每段多角調腿必須保留日期欄位");
assert.deepEqual(terminalHelpers.map((child) => child.teacherCode), ["E", "F"]);
const alternative = materializeMultiPlan(lazyRoot, [firstHelper.key, terminalHelpers[1].key]);
assert.ok(alternative?.legs.some((leg) => leg.toTeacherCode === "F"), "應可留在 C、D 分支並以 F 取代失敗的 E");
assert.deepEqual(alternative?.inquiryChain, [...alternative.adjustmentChain].reverse(), "詢問次序必須與調課次序相反");

const cachedCandidates = findCandidates(model, {
  ...options,
  advanced: true,
  multiAngle: 4,
  precomputedMultiPlans: { byAngle: lazyResult },
});
assert.equal(cachedCandidates.filter((candidate) => candidate.type === "多角調").length, 1, "候選搜尋可重用已計算的多角調結果");

console.log("MULTI_ANGLE_OK");
