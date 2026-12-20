import assert from "node:assert/strict";
import { matchesTeacherSearch, teacherSearchTerms } from "../public/model.js";

const hit = (search) => [{ name: "洪甲", code: "101" }, { name: "陳乙", code: "202" }, { name: "王丙", code: "303" }]
  .filter((teacher) => matchesTeacherSearch(teacher, search)).map((teacher) => teacher.name).join();
for (const search of ["洪、陳", "洪，陳", "洪,陳", "洪 陳"]) assert.equal(hit(search), "洪甲,陳乙", search);
assert.equal(hit("洪、"), "洪甲", "打到一半不會全部跑出來");
assert.equal(hit("王、101"), "洪甲,王丙", "姓名與代碼可混用");
assert.equal(hit(""), "洪甲,陳乙,王丙");
assert.deepEqual(teacherSearchTerms("、 ，"), [], "只打標點＝沒搜尋");
console.log("assert-teacher-search ok");
