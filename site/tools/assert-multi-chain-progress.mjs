// 多角調詢問：層的順序、詢問順序自訂、舊存檔相容、失敗是刪選項還是整條退回。
import assert from "node:assert/strict";
import { multiChainLayers, multiChainMoves, multiChainProgress, legSignature } from "../public/model.js";

const lesson = (id, teacherCode) => ({ id, teacherCode });
const target = lesson("me-1", "ME");
// displayChain 的原始順序是「釋放層…, 第 1 層」；故意打亂確認順序要靠老師接續找回來。
const meA = { fromTeacherCode: "ME", toTeacherCode: "A", fromLesson: target, toLesson: lesson("a-2", "A") };
const aB = { fromTeacherCode: "A", toTeacherCode: "B", fromLesson: lesson("a-1", "A"), toLesson: lesson("b-3", "B") };
const bC = { fromTeacherCode: "B", toTeacherCode: "C", fromLesson: lesson("b-1", "B"), toLesson: lesson("c-4", "C") };
const bD = { ...bC, toTeacherCode: "D", toLesson: lesson("d-5", "D") };
const plan = (last) => ({ type: "多角調", target, displayChain: [aB, last, meA] });

assert.deepEqual(multiChainLayers(plan(bC)).map((leg) => leg.toTeacherCode), ["A", "B", "C"], "第 1 層是我和 A，依序接到最後一位");
assert.deepEqual(multiChainLayers({ target, legs: [bC, aB, meA] }).map((leg) => leg.toTeacherCode), ["A", "B", "C"], "沒有 displayChain 時用 legs");
assert.deepEqual(multiChainLayers(null), [], "壞資料不丟錯");

const twoFinals = { status: "confirming", candidates: [plan(bC), plan(bD)] };
const [A, B, C, D] = [meA, aB, bC, bD].map(legSignature);
let progress = multiChainProgress(twoFinals);
assert.equal(progress.total, 3);
assert.equal(progress.current, 0, "還沒點選老師：不預設先問誰");
assert.equal(progress.allAgreed, false);
progress = multiChainProgress(twoFinals, B);
assert.deepEqual([progress.current, progress.penultimate, progress.failureDropsOption, progress.pickIndex], [2, true, false, 0], "可以先問第 2 位");
progress = multiChainProgress(twoFinals, D);
assert.deepEqual([progress.current, progress.lastLayer, progress.failureDropsOption, progress.pickIndex], [3, true, true, 1], "可以先問最後一層的某一個選項，失敗只刪那一個");
assert.equal(multiChainProgress({ ...twoFinals, candidates: [plan(bC)] }, C).failureDropsOption, false, "最後一個選項失敗就整條退回");
progress = multiChainProgress({ ...twoFinals, agreedLegs: [D, B] });
assert.deepEqual([progress.confirmed, progress.allAgreed, progress.current], [2, false, 0], "不按順序同意也算進度");
assert.equal(multiChainProgress({ ...twoFinals, candidates: [plan(bC)], agreedLegs: [C, B] }).focusKey, A, "只剩一位時自動帶到那一位");
progress = multiChainProgress({ ...twoFinals, agreedLegs: [D, B, A] });
assert.deepEqual([progress.allAgreed, progress.pickIndex, progress.current], [true, 1, 0], "全員同意的是第二個方案");
progress = multiChainProgress({ ...twoFinals, agreedLegs: [A, B, C, D] });
assert.equal(progress.pickIndex, -1, "兩個方案都全員同意：要使用者選一個");
assert.equal(multiChainProgress({ ...twoFinals, agreedLegs: [A, B, C, D] }, A).pickIndex, -1, "點共用的老師不算選了方案");
assert.equal(multiChainProgress({ ...twoFinals, agreedLegs: [A, B, C, D] }, D).pickIndex, 1);

// 舊存檔（依序問到第幾位）與不可信的內容
assert.deepEqual([...multiChainProgress({ ...twoFinals, confirmedLayers: 2 }).agreed], [A, B]);
progress = multiChainProgress({ ...twoFinals, confirmedLayers: "99", chainPick: 7, failedLayer: -3 });
assert.deepEqual([progress.confirmed, progress.allAgreed, progress.pickIndex, progress.failedLayer], [3, true, 1, 0]);
assert.equal(multiChainProgress({ ...twoFinals, agreedLegs: ["<img>", 3, null] }, "<img>").confirmed, 0, "不認得的識別一律忽略");
assert.equal(multiChainProgress({ ...twoFinals, status: "confirmed" }).confirmed, 3, "已確認＝全部層都完成");

// 課務組：每一層兩堂課都要有接手的人；存過的日期依 legs 的索引對回層，不可對錯層。
const named = (leg, from, to) => ({ ...leg, fromTeacherName: from, toTeacherName: to });
const meAN = named(meA, "我", "甲"), aBN = named(aB, "甲", "乙"), bCN = named(bC, "乙", "丙");
const moves = multiChainMoves({ target, displayChain: [aBN, bCN, meAN], legs: [{ ...bCN }, { ...aBN }, { ...meAN }], plannedSegmentDates: [{ index: 0, dates: ["2026-11-20"] }, { index: 1, dates: ["2026-11-19"] }, { index: 2, dates: ["2026-11-18"] }] }, "2026-11-10");
assert.deepEqual(moves.map((move) => move.back.date), ["2026-11-18", "2026-11-19", "2026-11-20"], "日期跟著層走，不是跟 legs 的順序");
assert.deepEqual(moves.flatMap((move) => [move.out.lesson.id, move.out.takenBy, move.back.lesson.id, move.back.takenBy]), ["me-1", "甲", "a-2", "我", "a-1", "乙", "b-3", "甲", "b-1", "丙", "c-4", "乙"], "三層六堂課都有接手的人，含被釋放那堂");
assert.equal(moves[1].out.date, "2026-11-10", "被釋放的課都在原課務那天");

console.log("assert-multi-chain-progress: ok");
