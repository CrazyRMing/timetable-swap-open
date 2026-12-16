import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const expected = '$("endDate").addEventListener("change", () => autoApplyDateRange(false));';
if (!source.includes(expected)) {
  throw new Error("END_DATE_CHANGE_HANDLER_INVALID");
}
for (const control of ["endDate", "startPeriod", "endPeriod"]) {
  if (source.includes(`$("${control}").addEventListener("change", autoApplyDateRange);`)) {
    throw new Error(`${control.toUpperCase()}_CHANGE_HANDLER_PASSES_EVENT_OBJECT`);
  }
}
// 選完互代第一段會立即開第二個日曆。重現文件捕獲 click 先於格子處理 click 的順序。
const calendarCode = source.slice(source.indexOf("// 頁內日曆"), source.indexOf("function promptPlanDate("));
const doc = new EventTarget();
let box;
doc.getElementById = () => box;
doc.body = { appendChild(element) { box = element; } };
doc.createElement = () => Object.assign(new EventTarget(), {
  style: {}, offsetWidth: 280, offsetHeight: 320,
  setAttribute() {}, contains(target) { return target.owner === this; },
  remove() { box = null; },
});
const open = runInNewContext(calendarCode + "\nopenDateCalendar", {
  document: doc, state: {}, AbortController,
  window: { innerHeight: 844, innerWidth: 390, scrollX: 0, scrollY: 0, setTimeout: (fn) => fn() },
  todayValue: () => "2026-12-01", pad: (n) => String(n).padStart(2, "0"),
});
const anchor = { value: "2026-12-01", getBoundingClientRect: () => ({ top: 0, bottom: 44, left: 0 }) };
function clickCalendar(selector, dataset) {
  const owner = box;
  const target = { owner, dataset, closest: (match) => match === selector ? target : null };
  for (const receiver of [doc, owner]) {
    const event = new Event("click");
    Object.defineProperty(event, "target", { value: target });
    receiver.dispatchEvent(event);
  }
}
open(anchor, null, anchor, () => open(anchor));
clickCalendar("[data-calendar-date]", { calendarDate: "2026-12-01" });
clickCalendar("[data-calendar-move]", { calendarMove: "1" });
assert.ok(box?.innerHTML.includes('data-calendar-date="2027-01-01"'), "第二段換月後日曆仍須開啟");
doc.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
assert.equal(box, null);
console.log("DATE_RANGE_HANDLER_OK");
