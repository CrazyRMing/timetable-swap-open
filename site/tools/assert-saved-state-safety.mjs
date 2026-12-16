// 「上傳復原」的安排檔不可信：id／status 會進 HTML 屬性、節次會進 innerHTML。檢查載入時有過濾，且這些值輸出前有跳脫。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

// 輸出端：不可再有未跳脫的方案 id／狀態／節次
assert.ok(!app.includes('="${proposal.id}"'), "proposal.id 放進屬性前要 escapeHtml");
assert.ok(!app.includes("history-card ${proposal.status}"), "proposal.status 放進 class 前要 escapeHtml");
assert.ok(!app.includes("第 ${candidate.reciprocal.period} 節"), "對應課節次要 escapeHtml");

// 載入端：只收合法的方案（把函式取出來實際跑）
assert.ok(app.includes("saved.proposals.filter(isValidSavedProposal)"), "載入時要過濾方案");
const source = app.match(/const PROPOSAL_STATUSES[\s\S]*?\nfunction isValidSavedProposal[\s\S]*?\r?\n\}\r?\n/)?.[0];
assert.ok(source, "找不到 isValidSavedProposal");
const isValid = new Function(`${source}; return isValidSavedProposal;`)();
const good = { id: "proposal-1790000000000-a1b2c3", status: "confirming", targetTaskId: "2026-09-08::401" };
assert.equal(isValid(good), true);
assert.equal(isValid({ ...good, status: "confirmed" }), true);
assert.equal(isValid({ ...good, id: 'x" onmouseover="alert(1)' }), false, "id 含引號要拒絕");
assert.equal(isValid({ ...good, id: "<img src=x onerror=alert(1)>" }), false, "id 含標籤要拒絕");
assert.equal(isValid({ ...good, status: '"><script>' }), false, "不明狀態要拒絕");
assert.equal(isValid({ ...good, targetTaskId: 5 }), false);
assert.equal(isValid(null), false);
console.log("saved state safety ok");
