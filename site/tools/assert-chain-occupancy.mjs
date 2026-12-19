// 多角調的占用：可選日期與確認時的衝堂檢查要一致，中間老師不可被重複排課，也不可被錯誤日期誤擋。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { enumerateMultiPlans, reservedSlotKey } from "../public/model.js";

const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const names = ["assignmentSlotKey", "reservedSlotOwners", "reservedSlots", "candidateConflict", "proposalAssignments", "multiReciprocalLegIndex", "planningDateOptionsForLesson", "segmentDateOptions", "legTeacherCodes", "swapTeacherCodes", "initiatorCodeOf", "receiverCodesOf", "chainDoubleBooked"];
const source = names.map((name) => app.match(new RegExp(`^function ${name}\\([\\s\\S]*?\\n\\}\\n`, "m"))?.[0] ?? assert.fail(`找不到 ${name}`)).join("\n");
const WED = ["2026-10-14", "2026-10-21"];
const state = { currentTeacherCode: "ME", proposals: [], candidatePlanDates: new Map(), model: { teacherSlots: new Map(), lessonById: new Map() } };
const api = new Function("state", "slotKey", "dateRange", "dateToDay", "addDays", "weekInfoForDate", "isEighthPeriodOpen", "candidatePlanningSegments", "isSchoolAssignment", "lessonsAt", "reservedSlotKey",
  `${source}; return { chainDoubleBooked, swapTeacherCodes, legTeacherCodes, candidateConflict, proposalAssignments, segmentDateOptions };`)(
  state, (code, when, period) => `${code}|${when}|${period}`, () => WED, () => "三", (date) => date, () => null, () => true, () => [], () => false, (_, code, day, period, date) => state.base?.has(`${code}|${date}|${period}`) ? [{}] : [], reservedSlotKey);

const lesson = (id, day, period) => ({ id, day, period });
const task = (id, period) => ({ id, date: "2026-10-12", lesson: { ...lesson(`${id}-me`, "一", period), teacherCode: "ME" } });
// 第 1 層 我↔mid（日期 2026-10-15 週四第 5 節），第 2 層 mid↔last（週三第 period 節）
const chain = (t, mid, last, lastLesson, date) => ({
  type: "多角調", teacher: { code: mid }, target: t.lesson,
  legs: [
    { fromTeacherCode: mid, toTeacherCode: last, fromLesson: lesson(`${t.id}-${mid}`, "一", t.lesson.period), toLesson: lastLesson, toDate: date },
    { fromTeacherCode: "ME", toTeacherCode: mid, fromLesson: t.lesson, toLesson: lesson(`${t.id}-m`, "四", t.lesson.period), toDate: "2026-10-15" },
  ],
});
const confirm = (t, candidate) => { state.proposals = [{ status: "confirmed", targetTaskId: t.id, assignments: api.proposalAssignments(candidate, t) }]; };
const t1 = task("t1", 1);
const t2 = task("t2", 2);
const options = (candidate, t) => api.segmentDateOptions({ teachers: api.legTeacherCodes(candidate.legs[0]), lesson: candidate.legs[0].toLesson }, t);

// 1. 同一位中間老師，兩筆都要在同一天同一節去上不同人的課 → 選日期就要排除，確認也要擋下
confirm(t1, chain(t1, "A", "B", lesson("b", "三", 3), WED[0]));
let second = chain(t2, "A", "C", lesson("c", "三", 3), WED[0]);
assert.ok(api.candidateConflict(second, t2), "中間老師被重複排課要擋下");
assert.deepEqual(options(second, t2), [WED[1]], "被占用的那天不可選");

// 2. 末位老師的同一堂課已經換給別人 → 選日期時就看得出來，不會等到確認才發現
second = chain(t2, "D", "B", lesson("b", "三", 3), WED[0]);
assert.ok(api.candidateConflict(second, t2));
assert.deepEqual(options(second, t2), [WED[1]]);

// 3. 原節次那堂在原課務當天，不在調課日期：中間老師在調課日「原節次」另有安排不算衝堂
state.proposals = [{ status: "confirmed", targetTaskId: "t9", assignments: [{ teacherCode: "A", day: "三", date: WED[0], period: 2, lessonId: "x" }] }];
second = chain(t2, "A", "C", lesson("c", "三", 3), WED[0]);
second.legs[0].fromDate = WED[0]; // 舊版存下的錯誤日期也不可採用
assert.equal(api.candidateConflict(second, t2), null, "不可誤擋");
assert.deepEqual(options(second, t2), WED);

// 4. 指定日期的課已被占用 → 沒有可選日期
state.proposals[0].assignments = [{ teacherCode: "C", day: "三", date: WED[0], period: 3, lessonId: "c" }];
second.legs[0].toLesson.date = WED[0];
assert.deepEqual(options(second, t2), []);
// 5. 協同授課：同一堂課已由 B 換出，不能再由協同的 B2 換出一次
const co = (candidate, target, reciprocal) => { candidate.legs[0].coTeaching = { requiresAllTeachers: true, targetTeacherCodes: target, reciprocalTeacherCodes: reciprocal }; return candidate; };
confirm(t1, co(chain(t1, "A", "B", lesson("b", "三", 3), WED[0]), ["A"], ["B", "B2"]));
second = co(chain(t2, "D", "B2", lesson("b2", "三", 3), WED[0]), ["D"], ["B", "B2"]);
assert.ok(api.candidateConflict(second, t2), "協同的同一堂課不可換出兩次");
assert.deepEqual(options(second, t2), [WED[1]]);

// 6. 純調課／互代與多角調交叉：B 的同一堂課同一天只能換出一次，跨週不受影響
for (const type of ["調課", "互代"]) {
  const swap = (date) => ({ type, teacher: { code: "B" }, reciprocal: { ...lesson("b", "三", 3), date } });
  second = chain(t2, "A", "B", lesson("b", "三", 3), WED[0]);
  confirm(t1, swap(WED[0]));
  assert.ok(api.candidateConflict(second, t2), `先${type}再多角調`);
  assert.deepEqual(options(second, t2), [WED[1]]);
  confirm(t2, second);
  assert.ok(api.candidateConflict(swap(WED[0]), t1), `先多角調再${type}`);
  assert.equal(api.candidateConflict(swap(WED[1]), t1), null, "跨週不可誤擋");
  assert.deepEqual(api.segmentDateOptions({ teachers: api.swapTeacherCodes(swap(), t1), lesson: lesson("b", "三", 3) }, t1), [WED[1]]);
}

// 7. 協同授課的原課務整堂調走後，協同的另一位不能再替同一堂課另外安排；互代只換一個人，另一位可以自己找人
const coSwap = { type: "調課", teacher: { code: "C" }, reciprocal: { ...lesson("c", "三", 3), date: WED[0] }, coTeaching: { requiresAllTeachers: true, targetTeacherCodes: ["ME", "ME2"], reciprocalTeacherCodes: ["C"] } };
const partner = { ...t1, id: "t1-partner", lesson: { ...t1.lesson, teacherCode: "ME2" } };
const substitute = { type: "代課", teacher: { code: "S" } };
confirm(t1, coSwap);
assert.ok(api.candidateConflict(substitute, partner), "先調課再代課");
confirm(partner, substitute);
assert.ok(api.candidateConflict(coSwap, t1), "先代課再調課");
confirm(t1, { type: "互代", teacher: { code: "C" }, reciprocal: { ...lesson("c", "三", 3), date: WED[0] } });
assert.equal(api.candidateConflict(substitute, partner), null, "互代只換一個人");

// 8. 沒有合法日期的方案不可當作完成
assert.ok(/function segmentSettled[\s\S]*?return selected\.length === 1 && options\.includes\(selected\[0\]\);/.test(app));

// 9. 接手的老師那一天自己有課（例如只有雙週有課）→ 那天不可選
state.proposals = [];
state.base = new Set([`ME|${WED[0]}|3`]);
assert.deepEqual(api.segmentDateOptions({ teachers: ["ME", "B"], receivers: ["ME"], lesson: lesson("b", "三", 3) }, t1), [WED[1]]);
state.base = null;

// 10. 同一條多角調內，協同老師不可同時接手兩班
const twice = chain(t1, "B", "D", lesson("d", "三", 3), WED[0]);
assert.equal(api.chainDoubleBooked(twice), false);
twice.legs[1].coTeaching = { requiresAllTeachers: true, targetTeacherCodes: ["ME"], reciprocalTeacherCodes: ["B", "D"] };
assert.equal(api.chainDoubleBooked(twice), true);

// 搜尋時就要排除：B 和 D 協同上 X 班，B 再請 D 換 Y 班 → D 在原節次要接兩班
const plansWhen = (group) => {
  const make = (teacherCode, classCode, day, period, coTeachingTeacherCodes = []) => ({ id: `${teacherCode}-${classCode}-${day}${period}`, classCode, teacherCode, course: "課", day, period, date: "", weekType: "", running: false, coTeachingTeacherCodes });
  const lessons = [make("A", "X", "一", 1), make("B", "Y", "一", 1), make("B", "X", "二", 2, group), ...(group.length ? [make("D", "X", "二", 2, group)] : []), make("D", "Y", "三", 3)];
  const by = (key) => Map.groupBy(lessons, key);
  const model = { teachers: ["A", "B", "D"].map((code) => ({ code, name: code })), lessons, teacherSlots: by((l) => `${l.teacherCode}|${l.day}|${l.period}`), lessonsByTeacher: by((l) => l.teacherCode), lessonsByClass: by((l) => l.classCode), dateSpecificTeacherSlots: new Map(), extensions: {} };
  return enumerateMultiPlans(model, { currentTeacherCode: "A", target: lessons[0] }).byAngle[3].plans.length;
};
assert.equal(plansWhen([]), 1, "沒有協同時是合法的三角調");
assert.equal(plansWhen(["B", "D"]), 0, "協同老師不可同時接手兩班");

// 11. 畫面切到別的教師後重算，發起人仍是原課務的老師
state.currentTeacherCode = "OTHER";
assert.ok(!api.proposalAssignments(chain(t1, "A", "B", lesson("b", "三", 3), WED[0]), t1).some((item) => item.teacherCode === "OTHER"));
console.log("assert-chain-occupancy: ok");
