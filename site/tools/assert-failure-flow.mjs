// 放棄／記錄失敗只針對選中的那一個選項：寫入原因、其他選項維持待確認、沒有其他選項才退回紅色、被移除的選項不會被藏起來。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

// 稱呼與機制（靜態）
assert.ok(!app.includes("確認中"), "唯一稱呼是「待確認」，不可出現「確認中」");
assert.ok(!/failedFingerprints|data-fail-proposal/.test(app), "不再有整個方案一次失敗、也不再藏起失敗的選項");
assert.ok(app.includes("data-fail-reason") && app.includes("data-fail-option"), "記錄失敗要有原因輸入框");
assert.ok(app.includes("data-chain-fail-reason") && app.includes("data-restore-branch"), "多角調失敗要能寫原因；舊版分支失敗紀錄仍能復原");

// 行為：把 removeProposalOption 取出，用假的狀態執行
const source = app.match(/function removeProposalOption[\s\S]*?\r?\n\}\r?\n/)?.[0];
assert.ok(source, "找不到 removeProposalOption");
const names = ["activeTask", "getTaskProposal", "proposalCandidates", "state", "candidateKey", "updateProposal", "proposalAssignments", "saveDraft", "renderAll", "proposalBoardTeacherCode", "isMultiProposal", "multiChainProgress", "multiChainLayers"];
function scenario(selectedKey, chain = null) {
  const proposal = { id: "p1", status: "confirming", assignments: [], events: [], candidates: ["a", "b", "c"].map((key) => ({ key, teacher: { name: `老師${key}` } })) };
  const state = { selectedCandidateKeys: new Set([selectedKey]), candidatePlanDates: new Map(), events: [], boardTeacherCode: "", currentTeacherCode: "me" };
  const reverted = [];
  const run = new Function(...names, `${source}; return removeProposalOption;`)(
    () => ({ id: "t1" }), () => proposal, (p) => p.candidates, state, (c) => c.key,
    (...args) => reverted.push(args), () => [], () => {}, () => {}, () => "", () => Boolean(chain), () => chain, () => chain?.layers ?? []);
  return { proposal, state, reverted, run };
}

const first = scenario("b");
first.run("記錄失敗", "對方不同意");
assert.deepEqual(first.proposal.candidates.map((c) => c.key), ["a", "c"], "只移除不同意的那位老師");
assert.equal(first.proposal.status, "confirming", "還有其他選項，維持待確認");
assert.equal(first.reverted.length, 0, "還有其他選項，不可退回紅色");
const record = first.proposal.events.at(-1);
assert.equal(record.action, "記錄失敗：老師b");
assert.equal(record.reason, "對方不同意", "失敗原因要寫進紀錄");

const second = scenario("a");
second.run("放棄預計方案");
second.state.selectedCandidateKeys = new Set(["c"]);
second.run("記錄失敗", "也不同意");
assert.deepEqual(second.proposal.candidates.map((c) => c.key), ["b"]);
second.state.selectedCandidateKeys = new Set(["b"]);
second.run("放棄預計方案");
assert.equal(second.reverted.length, 1, "最後一個選項被移除才退回紅色");
assert.deepEqual(second.reverted[0].slice(0, 2), ["p1", "reverted"]);
assert.equal(second.proposal.events.length, 3, "每一步都有紀錄");

// 最後一個選項被記錄失敗：原因只寫一次（在失敗那一筆），退回時不再重複
const third = scenario("a");
third.proposal.candidates.splice(1);
third.run("記錄失敗", "只剩它也不同意");
assert.equal(third.reverted.length, 1, "最後一個選項失敗要退回紅色");
assert.equal(third.reverted[0][2], "", "退回不再重複寫原因");
assert.equal(third.proposal.events.at(-1).reason, "只剩它也不同意", "原因寫在記錄失敗那一筆");
// 多角調：最後一層之前失敗，整條鏈退回（狀態 failed），紀錄寫出斷在第幾層；放棄則是 reverted。
const layers = [{ fromTeacherName: "我", toTeacherName: "A" }, { fromTeacherName: "A", toTeacherName: "B" }, { fromTeacherName: "B", toTeacherName: "C" }];
const middle = scenario("a", { layers, current: 2, total: 3, pickIndex: 0, failureDropsOption: false });
middle.run("記錄失敗", "A 不同意");
assert.deepEqual(middle.reverted[0].slice(0, 3), ["p1", "failed", "A 不同意"], "中間層失敗：整條鏈退回並保留原因");
assert.equal(middle.proposal.failedLayer, 2, "記下斷在第 2 層");
assert.equal(middle.proposal.candidates.length, 3, "失敗不刪選項，紀錄完整保留");
assert.match(middle.reverted[0][4], /第 2 層 A↔B/, "紀錄只寫一筆，寫出斷在哪一層、哪兩位老師");
const abandon = scenario("a", { layers, current: 1, total: 3, pickIndex: 0, failureDropsOption: false });
abandon.run("放棄預計方案");
assert.equal(abandon.reverted[0][1], "reverted", "放棄整條鏈是退回，不算失敗");
assert.equal(abandon.proposal.failedLayer, undefined);
const lastLayer = scenario("b", { layers, current: 3, total: 3, pickIndex: -1, failureDropsOption: true });
lastLayer.run("記錄失敗", "C 沒空");
assert.deepEqual(lastLayer.proposal.candidates.map((c) => c.key), ["a", "c"], "最後一層還有其他選項：只刪這一個");
assert.equal(lastLayer.reverted.length, 0);
// 退回上一位：進度減一、紀錄保留；退回倒數第二位時，他沒勾的選項放回來。
const undoSource = app.match(/function undoChainLayer[\s\S]*?\r?\n\}\r?\n/)?.[0];
assert.ok(undoSource, "找不到 undoChainLayer");
function undoScenario(confirmed, total) {
  const proposal = { id: "p1", status: "confirming", confirmedLayers: confirmed, chainPick: 1, events: [], candidates: [{ key: "a" }], droppedFinals: [{ key: "b" }] };
  const state = { events: [], selectedCandidateKeys: new Set(["a"]) };
  const run = new Function("multiChainProgress", "proposalCandidates", "multiChainLayers", "chainAskedCandidate", "proposalAssignments", "activeTask", "state", "saveDraft", "renderAll", `${undoSource}; return undoChainLayer;`)(
    (p) => ({ confirmed: p.confirmedLayers, total }), (p) => p.candidates, () => [{ toTeacherName: "甲" }, { toTeacherName: "乙" }, { toTeacherName: "丙" }], () => null, () => [], () => ({}), state, () => {}, () => {});
  run(proposal);
  return proposal;
}
const backToPenultimate = undoScenario(2, 3);
assert.equal(backToPenultimate.confirmedLayers, 1);
assert.deepEqual(backToPenultimate.candidates.map((c) => c.key), ["a", "b"], "退回倒數第二位：沒勾的選項放回來");
assert.equal(backToPenultimate.events.at(-1).action, "退回：取消 乙 的同意", "退回要留紀錄");
const fromAgreed = undoScenario(3, 3);
assert.equal(fromAgreed.chainPick, undefined, "退回後要重選最後一層");
assert.deepEqual(fromAgreed.candidates.map((c) => c.key), ["a"], "退回最後一位不動選項");
console.log("failure flow ok");
