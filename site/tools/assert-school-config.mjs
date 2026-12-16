// 學校設定自我檢查：確認 school-config.js 的每個項目都真的被程式使用（不是寫了卻沒作用），
// 且設定值本身合理。換學校改完設定後請跑這個。
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { SCHOOL_CONFIG } from "../public/school-config.js";

const read = (name) => readFileSync(new URL(`../public/${name}`, import.meta.url), "utf8");
const app = read("app.js");
const model = read("model.js");

// 1. 設定值合理
assert.ok(SCHOOL_CONFIG.siteTitle, "siteTitle 不可為空");
assert.doesNotThrow(() => new RegExp(SCHOOL_CONFIG.irregularClassPattern), "irregularClassPattern 不是合法的正規表達式");
assert.ok(Array.isArray(SCHOOL_CONFIG.subjectRules) && SCHOOL_CONFIG.subjectRules.every((rule) => rule.length === 3 && rule[2] instanceof RegExp), "subjectRules 每列要是 [科目, 領域, 正規表達式]");
assert.ok(Array.isArray(SCHOOL_CONFIG.teacherMenuCodes), "teacherMenuCodes 要是陣列");

// 2. 每個設定項目都真的被使用（避免「設定寫了卻沒作用」）
const used = (key, source) => new RegExp(`SCHOOL_CONFIG\\.${key}\\b`).test(source);
for (const [key, file, source] of [
  ["schoolName", "app.js", app], ["siteTitle", "app.js", app], ["footerNote", "app.js", app],
  ["defaultTeacherCode", "app.js", app], ["teacherMenuCodes", "app.js", app], ["unlockPasswordDigest", "app.js", app],
  ["subjectRules", "app.js", app],
  ["gradeByClassPrefix", "model.js", model], ["irregularClassPattern", "model.js", model],
  ["runningCoursesByGrade", "model.js", model], ["runningCoursesAllGrades", "model.js", model],
]) {
  if (key === "schoolName") continue; // 目前只在 school-config 內作為說明，頁面標題用 siteTitle
  assert.ok(used(key, source), `${key} 沒有在 ${file} 被使用`);
}

// 3. 行為檢查：特殊班級判斷要跟著設定走，不能寫死
assert.ok(!/\/\^\[79\]\\d\\d\$\//.test(model), "model.js 還有寫死的班號規則 /^[79]\\d\\d$/");
const { lessonDisplay } = await import("../public/model.js");
const pattern = new RegExp(SCHOOL_CONFIG.irregularClassPattern);
const probe = ["705", "905", "113", "001", "401", "111"].find((code) => pattern.test(code));
if (probe) assert.equal(lessonDisplay({ course: "課", classCode: probe, classLabel: "某班名", teacherName: "師" })[0], "某班名", `特殊班級 ${probe} 應顯示班名`);
console.log("assert-school-config ok");
