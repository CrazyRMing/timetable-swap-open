// 適配器範例：把 pdf-teacher-table-extract.py 抽出的「教師課表原始檔」轉成本網站的 schedules.json。
// 用法：node site/tools/adapters/teacher-table-raw-to-schedule.mjs <原始檔.json> <輸出 schedules.json> <學校名稱> <學期代碼，如 115,1> [第1週的週一日期，如 2026-08-31]
//
// 規則（學校專屬的部分集中在最上面的常數，換學校請檢查）：
//   - 班級課表由教師課表反推：每個「有班號的格子」＝該班該節的一堂課，授課教師就是該頁的教師。
//   - 班號 305 → 「三年五班」（第一碼＝年級、後兩碼＝班序）。
//   - 格子文字：最後一行若是「兼課／輔導／實支」→ 標記；黏在課名後面或折行被拆開的標記也要認出來；
//     最後一行若是教室名稱（物理實驗室A、電腦教室B…）→ 教室，不併入課名；其餘各行相接成課名。
//   - 沒有班號的格子（選修、自主學習、社團）只進教師課表，不進班級課表。
import { readFileSync, writeFileSync } from "node:fs";

const [inputPath, outputPath, schoolName, term, anchorDate = "2026-08-31"] = process.argv.slice(2);
if (!inputPath || !outputPath || !schoolName || !term) {
  console.error("用法：node teacher-table-raw-to-schedule.mjs <原始檔.json> <輸出 schedules.json> <學校名稱> <學期代碼，如 115,1> [第1週的週一日期]");
  process.exit(2);
}

// ===== 學校專屬設定 =====
const MARKERS = ["兼課", "輔導", "實支"];
const ROOM_RE = /(教室|實驗室|團輔室|中心|體育館|運動場|圖書館|視聽室)[A-Z0-9]?$/;
const DAY_NAMES = ["一", "二", "三", "四", "五"];
const GRADE_NAMES = { 1: "一", 2: "二", 3: "三" };
const NUMERALS = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

const raw = JSON.parse(readFileSync(inputPath, "utf8"));
const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const numeral = (n) => (n <= 10 ? NUMERALS[n] : n < 20 ? `十${NUMERALS[n - 10]}` : `${NUMERALS[Math.floor(n / 10)]}十${NUMERALS[n % 10]}`);
const className = (code) => `${GRADE_NAMES[code[0]] ?? code[0]}年${numeral(Number(code.slice(1)))}班`;
const joinParts = (parts) => parts.reduce((out, part) => (out && /[A-Za-z0-9)]$/.test(out) && /^[A-Za-z0-9(]/.test(part) ? `${out} ${part}` : out + part), "");

// 解析一格：回傳 { course, mark, room }
function parseCell(lines) {
  let rest = lines.map(clean).filter(Boolean);
  let mark = "";
  if (rest.length > 1 && MARKERS.includes(rest.at(-1))) mark = rest.pop();
  let room = "";
  if (rest.length > 1 && ROOM_RE.test(rest.at(-1))) room = rest.pop();
  let course = joinParts(rest);
  for (const suffix of ["兼課", "實支"]) {
    if (!mark && course.endsWith(suffix) && course.length > suffix.length) { mark = suffix; course = course.slice(0, -suffix.length); }
  }
  if (!mark && course.endsWith("輔導") && course.length > 2) mark = "輔導"; // 國文輔導：課名本身就是輔導課
  return { course, mark: mark === "兼課" ? "兼" : mark, room };
}

const times = Object.fromEntries(Object.entries(raw.teachers.find((teacher) => Object.keys(teacher.times ?? {}).length >= 8)?.times ?? {}).map(([period, pair]) => [period, `${pair[0].slice(0, 2)}:${pair[0].slice(2)} ~ ${pair[1].slice(0, 2)}:${pair[1].slice(2)}`]));
const PERIOD_NAMES = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];
// PDF 沒印上課時間時（例如 pdf-teacher-grid-extract.py 的輸出），節次改由各教師表格的節次欄取聯集
const PERIODS = (Object.keys(times).length ? Object.keys(times).map(Number) : [...new Set(raw.teachers.flatMap((teacher) => teacher.periods ?? teacher.cells.map((cell) => cell.period)))]).sort((a, b) => a - b);

const teacherNodes = [];
const classSlots = new Map(); // 班號 → Map("星期|節次" → entries[])
let classLessons = 0;
let noClassLessons = 0;
raw.teachers.forEach((teacher, index) => {
  const code = `T${String(index + 1).padStart(3, "0")}`;
  const name = clean(teacher.name);
  const slots = new Map();
  for (const cell of teacher.cells) {
    const { course, mark } = parseCell(cell.lines);
    if (!course) continue;
    const key = `${cell.day}|${cell.period}`;
    const entries = slots.get(key) ?? [];
    const classes = cell.classes.length ? cell.classes : [""];
    for (const classCode of classes) {
      const entry = { course, mark };
      if (classCode) {
        entry.class = className(classCode);
        const classSlotsMap = classSlots.get(classCode) ?? new Map();
        const classEntries = classSlotsMap.get(key) ?? [];
        classEntries.push({ course, mark, teacher: name });
        classSlotsMap.set(key, classEntries);
        classSlots.set(classCode, classSlotsMap);
        classLessons += 1;
      } else {
        noClassLessons += 1;
      }
      entries.push(entry);
    }
    slots.set(key, entries);
  }
  teacherNodes.push({ code, label: `${code}｜${name}`, kind: "teacher", schedule: buildDays((day, period) => slots.get(`${day}|${period}`) ?? []) });
});

function buildDays(entriesAt) {
  return {
    days: DAY_NAMES.map((dayName, dayIndex) => ({
      name: dayName,
      periods: PERIODS.map((period) => ({ period: `第${PERIOD_NAMES[period - 1]}節`, time: times[period] ?? "", entries: entriesAt(dayIndex + 1, period) })),
    })),
  };
}

const classNodes = [...classSlots.keys()].sort().map((code) => ({
  code,
  label: `${code}｜${className(code)}`,
  kind: "class",
  schedule: buildDays((day, period) => classSlots.get(code).get(`${day}|${period}`) ?? []),
}));

const [termYear, termNo] = term.split(",");
const schedule = {
  meta: {
    term,
    term_label: `${termYear}學年度第${termNo}學期`,
    school: schoolName,
    source: "教師大表 PDF（班級課表由教師課表反推）",
    fetched_at: new Date().toISOString().slice(0, 10),
  },
  classes: classNodes,
  teachers: teacherNodes,
  extensions: { weekCalendar: { anchorDate, anchorWeek: 1, rule: "測試用；請依學校行事曆修正第 1 週的週一日期。" } },
};
writeFileSync(outputPath, JSON.stringify(schedule, null, 1) + "\n");
console.log(`完成：${classNodes.length} 班、${teacherNodes.length} 位教師；班級課 ${classLessons} 堂、無班號課 ${noClassLessons} 堂 → ${outputPath}`);
