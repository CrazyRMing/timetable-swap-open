import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { lessonsAt, normalizeScheduleData } from "../public/model.js";

const dir = mkdtempSync(join(tmpdir(), "webtable-check-"));
try {
  const input = join(dir, "input.json");
  const output = join(dir, "schedule.json");
  const teacherView = join(dir, "teachers.json");
  writeFileSync(input, JSON.stringify({ classes: [{ code: "101", className: "班級甲", cells: [
    { weekday: 1, section: 8, entries: [{ course: "數學", teachers: ["教師A"] }] },
    { weekday: 6, section: 1, entries: [{ course: "英文", teachers: ["教師A"] }] },
  ] }] }));
  writeFileSync(teacherView, JSON.stringify([{ name: "T02 教師B", cells: [[2, 8, "跨班課程 音樂 教室"]] }]));
  const adapter = fileURLToPath(new URL("./adapters/webtable-classtable-to-schedule.mjs", import.meta.url));
  execFileSync(process.execPath, [adapter, input, output, "測試", teacherView]);
  const raw = JSON.parse(readFileSync(output, "utf8"));
  const model = normalizeScheduleData(raw);
  const at = (name, day, period) => lessonsAt(model, model.teachers.find((t) => t.name === name).code, day, period);
  assert.equal(at("教師A", "一", 8)[0]?.course, "數學", "轉換時應保留班級的第八節");
  assert.equal(at("教師B", "二", 8)[0]?.running, true, "教師檢視獨有的第八節也要保留");
  assert.equal(at("教師A", "六", 1)[0]?.course, "英文", "轉換時應保留來源的週六欄");
} finally {
  rmSync(dir, { recursive: true });
}
