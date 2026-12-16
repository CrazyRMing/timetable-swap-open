// 多角調逐層確認：層的順序、進度夾範圍、失敗是刪選項還是整條退回。
import assert from "node:assert/strict";
import { multiChainLayers, multiChainMoves, multiChainProgress } from "../public/model.js";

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
let progress = multiChainProgress(twoFinals);
assert.equal(progress.total, 3);
assert.equal(progress.current, 1, "還沒確認從第 1 層開始");
assert.equal(progress.pickIndex, 0, "前幾層共用，不必選");
assert.equal(progress.failureDropsOption, false, "中間層失敗整條退回");
assert.equal(progress.penultimate, false);
assert.equal(multiChainProgress({ ...twoFinals, confirmedLayers: 1 }).penultimate, true, "問第 2 位（倒數第二位）時要勾選最後一層選項");

progress = multiChainProgress({ ...twoFinals, confirmedLayers: 2 });
assert.equal(progress.lastLayer, true);
assert.equal(progress.pickIndex, -1, "最後一層有兩個選項要先選一個");
assert.equal(progress.failureDropsOption, true, "最後一層還有其他選項：只刪這一個");
assert.equal(multiChainProgress({ ...twoFinals, confirmedLayers: 2, candidates: [plan(bC)] }).failureDropsOption, false, "最後一個選項失敗就整條退回");

progress = multiChainProgress({ ...twoFinals, confirmedLayers: "99", chainPick: 7, failedLayer: -3 });
assert.equal(progress.confirmed, 3, "安排檔的層數夾在範圍內");
assert.equal(progress.allAgreed, true);
assert.equal(progress.pickIndex, 1, "選項索引夾在範圍內");
assert.equal(progress.failedLayer, 0);
assert.equal(multiChainProgress({ ...twoFinals, status: "confirmed" }).confirmed, 3, "已確認＝全部層都完成");

// 課務組：每一層兩堂課都要有接手的人；存過的日期依 legs 的索引對回層，不可對錯層。
const named = (leg, from, to) => ({ ...leg, fromTeacherName: from, toTeacherName: to });
const meAN = named(meA, "我", "甲"), aBN = named(aB, "甲", "乙"), bCN = named(bC, "乙", "丙");
const moves = multiChainMoves({ target, displayChain: [aBN, bCN, meAN], legs: [{ ...bCN }, { ...aBN }, { ...meAN }], plannedSegmentDates: [{ index: 0, dates: ["2026-11-20"] }, { index: 1, dates: ["2026-11-19"] }, { index: 2, dates: ["2026-11-18"] }] }, "2026-11-10");
assert.deepEqual(moves.map((move) => move.back.date), ["2026-11-18", "2026-11-19", "2026-11-20"], "日期跟著層走，不是跟 legs 的順序");
assert.deepEqual(moves.flatMap((move) => [move.out.lesson.id, move.out.takenBy, move.back.lesson.id, move.back.takenBy]), ["me-1", "甲", "a-2", "我", "a-1", "乙", "b-3", "甲", "b-1", "丙", "c-4", "乙"], "三層六堂課都有接手的人，含被釋放那堂");
assert.equal(moves[1].out.date, "2026-11-10", "被釋放的課都在原課務那天");

console.log("assert-multi-chain-progress: ok");
