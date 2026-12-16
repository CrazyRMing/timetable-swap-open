// 特殊課判讀自我檢查：用一份含各種特殊課的小課表（虛構），確認 report-special-lessons 每一類都抓得到、不誤報一般課，
// 也確認單雙週寫在 mark（資料格式說明的寫法）一樣會生效。
// 換了學校的 school-config.js 也不會影響這份檢查：先換上這份檢查自己的設定，再載入 model.js（它在載入時讀設定）。
import assert from "node:assert/strict";
import { SCHOOL_CONFIG } from "../public/school-config.js";

Object.assign(SCHOOL_CONFIG, { gradeByClassPrefix: { Z: 1 }, irregularClassPattern: "^9", runningCoursesByGrade: {}, runningCoursesAllGrades: [], tutoringPeriods: [8], candidateFilters: [] });
const { normalizeScheduleData } = await import("../public/model.js");
const { specialLessonReport } = await import("./report-special-lessons.mjs");
const tutoring = SCHOOL_CONFIG.tutoringPeriods;
const nums = ["", "一", "二", "三", "四", "五", "六", "七", "八"];
const plainPeriod = [2, 3, 4, 5, 6, 7].find((p) => !tutoring.includes(p));
const cell = (day, period, entries) => ({ day, period: `第${nums[period]}節`, entries });
const sched = (cells) => {
  const days = new Map();
  for (const { day, period, entries } of cells) {
    if (!days.has(day)) days.set(day, []);
    days.get(day).push({ period, entries });
  }
  return { days: [...days].map(([name, periods]) => ({ name, periods })) };
};
// 一般科目：兩班都有，但時段錯開、散在很多節（不能被當成疑似跑班）。
const spread = (teacher, offset) => [1, 2, 3, 4, 5].map((d) => cell(["一", "二", "三", "四", "五"][d - 1], ((d + offset) % 4) + 4, [{ course: "測試地理", teacher }]));
const raw = {
  meta: { term: "115,1", term_label: "115學年度第1學期", school: "測試高中" },
  classes: [
    { label: "Z01｜測試一班", kind: "class", schedule: sched([
      cell("一", 1, [{ course: "測試數學", teacher: "王小明" }]),
      cell("二", 2, [{ course: "測試國文", teacher: "李大華" }, { course: "測試國文", teacher: "陳美玲" }]),
      cell("二", 3, [{ course: "測試美術", teacher: "林志強" }, { course: "測試音樂", teacher: "張雅婷" }]),
      cell("三", 1, [{ course: "測試化學", teacher: "王小明", mark: "單週" }, { course: "測試物理", teacher: "李大華", mark: "雙週" }]),
      cell("三", 2, [{ course: "測試公民", teacher: "林志強", mark: "單週" }, { course: "測試公民", teacher: "林志強", mark: "雙週" }]),
      cell("三", 8, [{ course: "測試數學輔導", teacher: "王小明" }]),
      cell("二", 8, [{ course: "測試王小明專題", teacher: "張雅婷" }]),
      cell("四", 8, [{ course: "測試王老師小明加強", teacher: "王老師小明" }]),
      cell("五", 8, [{ course: "測試翊班", teacher: "翊" }]),
      cell("四", 1, [{ course: "測試探究", teacher: "黃建國" }]),
      cell("五", 1, [{ course: "測試自主學習(9週)", teacher: "陳美玲" }]),
      cell("五", plainPeriod, [{ course: "測試英文輔導", teacher: "李大華" }]),
      ...spread("吳佳穎", 0),
    ]) },
    { label: "Z02｜測試二班", kind: "class", schedule: sched([
      cell("一", 1, [{ course: "測試數學", teacher: "王小明" }]),
      cell("四", 1, [{ course: "測試探究", teacher: "周文傑" }]),
      cell("三", 3, [{ course: "測試歷史", teacher: "鄭家豪", mark: "單週" }]),
      ...spread("吳佳穎", 2),
    ]) },
  ],
  teachers: [
    ...["王小明", "李大華", "陳美玲", "林志強", "張雅婷", "黃建國", "周文傑"].map((name, i) => ({ label: `T0${i + 1}｜${name}`, kind: "teacher", schedule: { days: [] } })),
    { label: "T08｜吳佳穎", kind: "teacher", schedule: sched([cell("一", 2, [{ course: "測試生物", class: "測試一班", mark: "單週" }, { course: "測試生物", class: "測試一班", mark: "雙週" }])]) },
    { label: "T09｜鄭家豪", kind: "teacher", schedule: sched([cell("五", 4, [{ course: "客語", class: "" }]), cell("一", 3, [{ course: "測試地科", class: "測試二班", mark: "單週" }, { course: "測試健康", class: "測試二班", mark: "雙週" }]), cell("三", 3, [{ course: "測試歷史", class: "測試二班", mark: "雙週" }])]) },
  ],
  // 只出現在週六課表的教師：姓名也要遮掉。
  extensions: { eighthPeriod: { teacherCodeAliases: [{ sourceName: "王老師小明", mappedCode: "T01" }, { sourceName: "翊", mappedCode: "T02" }] }, weekCalendar: { anchorDate: "2026-08-31", anchorWeek: 1 }, saturday: { classSchedules: [{ classCode: "Z01", dates: [{ date: "2026-09-05", periods: [{ period: "第一節", entries: [{ course: "測試週六甲營隊", teacher: "週六甲" }] }] }] }] } },
};

const report = specialLessonReport(raw);
const courses = (list, title) => list.find((s) => s.title.startsWith(title)).rows.map((r) => r.course).sort();
assert.deepEqual(courses(report.sections, "合班"), ["測試數學"], "同一位老師同節教兩班＝合班");
assert.deepEqual(courses(report.sections, "協同"), ["測試國文"], "同班同節同課兩位老師＝協同");
assert.deepEqual(courses(report.sections, "分組"), ["測試美術", "測試音樂"], "同班同節不同課＝分組");
assert.deepEqual(courses(report.sections, "單雙週"), ["測試健康", "測試化學", "測試地科", "測試歷史", "測試物理"], "mark 寫單週／雙週要生效；兩週相同的要合併成每週");
assert.deepEqual(courses(report.sections, "輔導課節次"), ["測試數學輔導", "測試王小明專題", "測試王老師小明加強", "測試翊班"].sort(), "tutoringPeriods 節次");
assert.ok(report.markdown.includes("測試（姓名）專題"), "課名夾帶的姓名要遮掉，課本身仍要列出");
assert.deepEqual(courses(report.sections, "跑班：沒有班號"), ["客語"], "沒有班號的課自動跑班");
assert.deepEqual(courses(report.suspicious, "疑似跑班"), ["測試探究"], "同年級兩班同一節同名課要列為可疑；時段錯開的一般科目不可誤報");
assert.deepEqual(courses(report.suspicious, "部分週次"), ["測試自主學習(9週)"], "部分週次寫法要列為可疑");
assert.deepEqual(courses(report.suspicious, "課名像輔導課"), ["測試英文輔導"], "輔導課名不在輔導節次要列為可疑");
assert.deepEqual(courses(report.suspicious, "班級課表和教師課表"), ["測試歷史"], "班級端單週、教師端雙週要列為來源不一致");
assert.deepEqual(courses(report.sections, "週六"), ["測試週六甲營隊"]);
for (const name of ["王小明", "李大華", "吳佳穎", "鄭家豪", "週六甲", "王老師小明", "翊"]) assert.ok(!report.markdown.includes(name), "報告不可出現教師姓名（含課名裡夾帶的）");
assert.match(report.markdown, new RegExp(`報告指紋：${report.fingerprint}`));
assert.equal(specialLessonReport(raw).fingerprint, report.fingerprint, "同一份資料指紋要穩定");
const moved = structuredClone(raw);
moved.classes[1].schedule.days[0].periods[0].period = "第七節";
assert.notEqual(specialLessonReport(moved).fingerprint, report.fingerprint, "一般課換時段，指紋也要變");

// 單雙週寫在 mark、兩週內容相同：班級端、教師端都要合併成每週一筆，不能只剩單週。
const model = normalizeScheduleData(raw);
const at = (day, period, course) => model.lessons.filter((l) => l.day === day && l.period === period && l.course === course);
assert.deepEqual(at("三", 2, "測試公民").map((l) => l.weekType), [""], "班級端 mark 單＋雙週相同要合併成每週");
assert.deepEqual(at("一", 2, "測試生物").map((l) => l.weekType), [""], "教師端 mark 單＋雙週相同要合併成每週");
assert.deepEqual([...at("一", 3, "測試地科"), ...at("一", 3, "測試健康")].map((l) => [l.weekType, Boolean(l.splitClass)]), [["單週", false], ["雙週", false]], "教師端 mark 單／雙週不同課＝隔週對開，不是分組");
console.log("assert-special-lessons ok");
