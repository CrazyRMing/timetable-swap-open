// 適配器範例：把網頁式線上課表查詢（用下拉選單切換班級的那一類）爬到的「班級課表」轉成本網站的 schedules.json。
// 用法：node site/tools/adapters/webtable-classtable-to-schedule.mjs <爬取的原始檔.json> <輸出 schedules.json> [學校名稱] [教師檢視.json]
// 教師檢視.json（選用，webtable-teacher-view-crawl.mjs 的輸出）：班級課表看不到「跨班課程」（彈性選修等），
// 提供它就會把這些課補進教師課表，標成「跑班」（只開放代課）。只有跨班課程的老師也會補成教師。
//
// 輸入格式（由瀏覽器端爬取腳本產生）：
//   { term: "115學年度 上學期", fetchedAt, times: [[時間], …], classes: [ { code, label, className, cells: [ { weekday, section, entries: [ { course, teachers: [姓名], room } ] } ] } ] }
// 教師課表由班級課表反推（班級格子裡的教師姓名 → 教師的 entries），所以只需要爬班級課表。
import { readFileSync, writeFileSync } from "node:fs";

const [inputPath, outputPath, schoolName = "（未填學校名稱）", teacherViewPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  console.error("用法：node webtable-classtable-to-schedule.mjs <原始檔.json> <輸出 schedules.json> [學校名稱]");
  process.exit(2);
}
const raw = JSON.parse(readFileSync(inputPath, "utf8"));
// 學校乙的一年級班名沒帶年級（餐旅A、餐旅B）：結尾是英文字母又沒有年級字的，依班號第一碼補上（餐旅A → 餐旅一A）。
for (const cls of raw.classes) {
  if (/[A-Z]$/.test(cls.className) && !/[一二三]/.test(cls.className)) cls.className = cls.className.replace(/([A-Z])$/, `${"一二三"[Number(cls.code[0]) - 1] ?? ""}$1`);
}

const DAY_NAMES = ["一", "二", "三", "四", "五", "六"];
const SECTION_NAMES = ["一", "二", "三", "四", "五", "六", "七", "八"];
const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

// 學期："115學年度 上學期" → term "115,1"、termLabel "115學年度第1學期"
const termMatch = /(\d+)學年度\s*([上下])學期/.exec(raw.term ?? "");
const term = termMatch ? `${termMatch[1]},${termMatch[2] === "上" ? 1 : 2}` : "";
const termLabel = termMatch ? `${termMatch[1]}學年度第${termMatch[2] === "上" ? 1 : 2}學期` : clean(raw.term);

const timeOf = (sectionIndex) => clean((raw.times?.[sectionIndex]?.[0] ?? "").replace(/\n/g, " ")).replace(/\s*~\s*/g, " ~ ");

// 同一班同一節可能有重複項目：以 (星期, 節次) 合併，課程去重。
const teacherCodeByName = new Map();
const teacherCode = (name) => {
  if (!teacherCodeByName.has(name)) teacherCodeByName.set(name, `T${String(teacherCodeByName.size + 1).padStart(3, "0")}`);
  return teacherCodeByName.get(name);
};

const classNodes = [];
const teacherSlots = new Map(); // 教師姓名 → Map("星期|節次" → entries[])
for (const cls of raw.classes) {
  const slots = new Map();
  for (const cell of cls.cells) {
    const key = `${cell.weekday}|${cell.section}`;
    const list = slots.get(key) ?? [];
    // 協同授課：同一格的教師欄會是「甲,乙」一個字串，要拆成各自的老師。
    for (const entry of cell.entries) {
      const names = entry.teachers.flatMap((text) => text.split(/[,，、]/)).map((name) => name.trim()).filter(Boolean);
      for (const teacher of names.length ? names : [""]) {
        if (!list.some((item) => item.course === entry.course && item.teacher === teacher)) list.push({ course: entry.course, mark: "", teacher });
        if (teacher) {
          const teacherMap = teacherSlots.get(teacher) ?? new Map();
          const entries = teacherMap.get(key) ?? [];
          if (!entries.some((item) => item.class === cls.className && item.course === entry.course)) entries.push({ class: cls.className, course: entry.course, mark: "" });
          teacherMap.set(key, entries);
          teacherSlots.set(teacher, teacherMap);
        }
      }
    }
    slots.set(key, list);
  }
  classNodes.push({
    code: cls.code,
    label: `${cls.code}｜${cls.className}`,
    kind: "class",
    schedule: buildDays((weekday, section) => slots.get(`${weekday}|${section}`) ?? []),
  });
}

// 跨班課程：教師檢視格子文字是「跨班課程 [兼] 課名 教室」，沒有班級。
if (teacherViewPath) {
  let added = 0;
  for (const teacher of JSON.parse(readFileSync(teacherViewPath, "utf8"))) {
    const name = clean(teacher.name).replace(/^\S+\s+/, ""); // 「709 王小明」→「王小明」
    for (const [weekday, section, text] of teacher.cells ?? []) {
      if (!text.startsWith("跨班課程")) continue;
      const tokens = clean(text.slice("跨班課程".length)).split(" ");
      if (tokens.length > 1) tokens.pop(); // 最後一個是教室
      if (tokens[0] === "兼" && tokens.length > 1) tokens.shift();
      const teacherMap = teacherSlots.get(name) ?? new Map();
      const key = `${weekday}|${section}`;
      const entries = teacherMap.get(key) ?? [];
      entries.push({ class: "", course: tokens.join(" "), mark: "跑班" });
      teacherMap.set(key, entries);
      teacherSlots.set(name, teacherMap);
      added += 1;
    }
  }
  console.log(`補進跨班課程 ${added} 格`);
}

function buildDays(entriesAt) {
  return {
    days: DAY_NAMES.map((name, dayIndex) => ({
      name,
      periods: SECTION_NAMES.map((sectionName, sectionIndex) => ({
        period: `第${sectionName}節`,
        time: timeOf(sectionIndex),
        entries: entriesAt(dayIndex + 1, sectionIndex + 1),
      })),
    })),
  };
}

const teacherNodes = [...teacherSlots.entries()].map(([name, slots]) => ({
  code: teacherCode(name),
  label: `${teacherCode(name)}｜${name}`,
  kind: "teacher",
  schedule: buildDays((weekday, section) => slots.get(`${weekday}|${section}`) ?? []),
}));

const schedule = {
  meta: { term, term_label: termLabel, school: schoolName, source: "網頁式線上課表查詢（班級課表，教師課表由班級反推）", fetched_at: raw.fetchedAt ?? "" },
  classes: classNodes,
  teachers: teacherNodes,
  // 週次起點需依學校行事曆確認；這裡先用常見的 8 月最後一個週一作為測試值。
  extensions: { weekCalendar: { anchorDate: "2026-08-31", anchorWeek: 1, rule: "測試用；請依學校行事曆修正第 1 週的週一日期。" } },
};
writeFileSync(outputPath, JSON.stringify(schedule, null, 1) + "\n");
console.log(`完成：${classNodes.length} 班、${teacherNodes.length} 位教師 → ${outputPath}`);
