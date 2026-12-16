// 安排檔（下載／上傳復原／自動保存）自我檢查：格式標記一致、不含整份課表、有課表版本比對。
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const fn = (name) => app.slice(app.indexOf(`function ${name}(`), app.indexOf("\n}\n", app.indexOf(`function ${name}(`)) + 2);

assert.match(fn("exportArrangement"), /format: "timetable-swap-adjustment"/, "匯出要寫格式標記");
assert.match(fn("importArrangement"), /format !== "timetable-swap-adjustment"/, "匯入要檢查格式標記");
assert.doesNotMatch(fn("arrangementState"), /scheduleRaw/, "安排檔不可含整份課表");
assert.match(fn("importArrangement"), /snapshotId\(/, "匯入要比對課表版本");
assert.match(fn("saveDraft"), /writeLocalArrangement\(\)/, "要自動存在本機");
const restore = new Function("localStorage", "localArrangementKey", "applySavedState", fn("restoreLocalArrangement") + "\nreturn restoreLocalArrangement();");
const saved = { startDate: "2026-12-07", proposals: [] };
let restored;
assert.equal(restore({ getItem: () => JSON.stringify({ state: saved }) }, () => "test", (value) => { restored = value; }), true);
assert.deepEqual(restored, saved, "尚未新增方案時也要復原已保存的日期範圍");
for (const id of ["exportArrangementButton", "importArrangementButton", "arrangementFileInput"]) assert.ok(html.includes(`id="${id}"`), `index.html 缺 ${id}`);
console.log("assert-arrangement-backup ok");
