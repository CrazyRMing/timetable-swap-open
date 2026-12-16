// 學校自訂規則（candidateFilters）：回傳 false 的方案不出現，沒有規則時結果不變。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCHOOL_CONFIG } from "../public/school-config.js";
import { findCandidates, normalizeScheduleData } from "../public/model.js";

const model = normalizeScheduleData(JSON.parse(readFileSync(new URL("../public/schedules.json", import.meta.url), "utf8")));
const teacher = model.teachers.find((t) => model.lessons.some((l) => l.teacherCode === t.code && !l.running && l.source === "class" && !l.date));
const target = model.lessons.find((l) => l.teacherCode === teacher.code && !l.running && l.source === "class" && !l.date);
const run = () => findCandidates(model, { currentTeacherCode: teacher.code, target, advanced: false });

assert.deepEqual(SCHOOL_CONFIG.candidateFilters, [], "預設不應有學校自訂規則");
const all = run();
assert.ok(all.some((c) => c.type === "調課") && all.some((c) => c.type === "代課"), "範本應有調課與代課方案");

SCHOOL_CONFIG.candidateFilters = [(candidate) => candidate.type !== "代課"];
const filtered = run();
assert.ok(filtered.length > 0 && filtered.every((c) => c.type !== "代課"), "規則應移除所有代課方案");
assert.equal(filtered.length, all.filter((c) => c.type !== "代課").length, "規則不應影響其他方案");

let seen = null;
SCHOOL_CONFIG.candidateFilters = [(candidate, context) => { seen ??= context; return true; }];
run();
assert.equal(seen.currentTeacherCode, teacher.code);
assert.equal(seen.target, target);
SCHOOL_CONFIG.candidateFilters = [];
console.log("candidate filters ok");
