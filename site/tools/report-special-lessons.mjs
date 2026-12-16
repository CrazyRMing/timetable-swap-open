// 特殊課判讀報告：node site/tools/report-special-lessons.mjs [課表.json]
// 預設讀 site/public/schedules.local.json，沒有就讀範本 schedules.json。
// 用網站自己的判斷（model.js 的 normalizeScheduleData ＋ school-config.js），列出跑班、合班、分組、協同、單雙週、輔導課、週六這些特殊課，
// 以及「網站當一般課、但看起來可能不是」的可疑項目。只印課名、班級碼、節次與教師人數，課名裡出現的教師姓名會遮掉，可以直接貼給使用者確認。
// 報告最後的「指紋」涵蓋整份課表與 school-config.js：課表或設定改了指紋就變，要重新給使用者確認（見 docs/改造成你的學校.md 的「導入紀錄」）。
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { maskTeacherNames, normalizeScheduleData } from "../public/model.js";
import { SCHOOL_CONFIG } from "../public/school-config.js";

const PARTIAL_WEEK_RE = /\(\s*\d+\s*[週周]\s*\)|（\s*\d+\s*[週周]\s*）|前半學期|後半學期|隔週|奇數週|偶數週/;
const TUTORING_NAME_RE = /輔導|課輔|補救|增能|夜自習|晚自習|早自習|晨讀|第八節/;
const configSource = readFileSync(new URL("../public/school-config.js", import.meta.url), "utf8");

const clean = (value) => String(value ?? "").trim();
const where = (lesson) => `${lesson.classCode || "（無班號）"} 週${lesson.date || lesson.day}${lesson.period}${lesson.weekType ? `(${lesson.weekType})` : ""}`;

function group(lessons) {
  const rows = new Map();
  for (const lesson of lessons) {
    const row = rows.get(lesson.course) ?? { course: lesson.course, count: 0, teachers: new Set(), samples: new Set() };
    row.count += 1;
    if (lesson.teacherCode) row.teachers.add(lesson.teacherCode);
    if (row.samples.size < 3) row.samples.add(where(lesson));
    rows.set(lesson.course, row);
  }
  return [...rows.values()].sort((a, b) => b.count - a.count || a.course.localeCompare(b.course));
}

// 跑班的典型樣子：同年級好幾個班在「同一節」上同名的課，而且這門課在該年級只開在一兩個時段。
// 一般科目各班時段錯開、散在很多節，不會符合。
function fixedSlotElectives(plain, config) {
  const gradeOf = (code) => config.gradeByClassPrefix?.[String(code ?? "").charAt(0)] ?? `?${String(code ?? "").charAt(0)}`;
  const byCourseGrade = new Map();
  for (const lesson of plain) {
    const key = `${lesson.course}|${gradeOf(lesson.classCode)}`;
    const entry = byCourseGrade.get(key) ?? new Map();
    const slot = `${lesson.date || lesson.day}|${lesson.period}|${lesson.weekType || ""}`;
    const list = entry.get(slot) ?? [];
    list.push(lesson);
    entry.set(slot, list);
    byCourseGrade.set(key, entry);
  }
  return [...byCourseGrade.values()]
    .filter((slots) => slots.size <= 2 && [...slots.values()].some((list) => new Set(list.map((l) => l.classCode)).size >= 2))
    .flatMap((slots) => [...slots.values()].flat());
}

// 設定只從 school-config.js 讀：model.js 也是讀它，兩邊才一致。
export function specialLessonReport(raw) {
  const config = SCHOOL_CONFIG;
  const model = normalizeScheduleData(raw);
  const lessons = model.lessons.filter((lesson) => lesson.course);
  const tutoring = new Set(config.tutoringPeriods ?? []);
  const sections = [
    ["跑班：課名或設定命中（只能代課）", "對照課程計畫書：確認是同時段並排、學生跨班分組上課。", (l) => l.running && l.classCode && !l.irregularClass && !l.combinedClass],
    ["跑班：沒有班號（自動當跑班）", "教師課表上只寫分組或合班代碼的課。確認不是轉檔漏掉班號。", (l) => !l.classCode],
    ["跑班：特殊班級碼（irregularClassPattern）", "社團、資源班、專班等學生來自不同班的班級。", (l) => l.irregularClass],
    ["合班：同一位老師同一節教多班", "確認是真的合班上課，不是資料重複。", (l) => l.combinedClass],
    ["分組：同班同節並排不同課", "只能和同分組的課互調。確認不是協同（協同是同一門課）、不是隔週輪流（要寫單雙週），也不是跑班。", (l) => l.splitClass],
    ["協同：同班同節同課多位老師", "調課時整組老師都要有空。", (l) => l.coTeaching],
    ["單雙週（隔週對開）", "單週、雙週上不同課或只上其中一週。需要 extensions.weekCalendar 才分得出週次。", (l) => l.weekType],
    [`輔導課節次（tutoringPeriods：${[...tutoring].join("、") || "未設定"}）`, "預設只和輔導課互換；確認節次與學校的輔導課一致。", (l) => tutoring.has(l.period)],
    ["週六或指定日期的課", "確認是否另有一份週六／營隊課表。", (l) => l.day === "六" || l.date],
  ].map(([title, hint, test]) => ({ title, hint, rows: group(lessons.filter(test)) }));

  const plain = lessons.filter((l) => !l.running && !l.splitClass && !l.coTeaching && !l.combinedClass);
  const configured = [...Object.values(config.runningCoursesByGrade ?? {}).flat(), ...(config.runningCoursesAllGrades ?? [])];
  const unused = configured.filter((name) => !lessons.some((l) => new RegExp(`^(?:${name})$`).test(l.course)));
  const suspicious = [
    ["疑似跑班：同年級多班同一節上同名課", "查課程計畫書：是選修／彈性學習／團體活動嗎？同一節是否並排多門課、學生跨班分組？是的話加進 runningCoursesByGrade；只是各班各自上（例如每班的彈性課程）就不用。", fixedSlotElectives(plain, config)],
    ["部分週次或隔週的寫法（網站不支援部分週次，會被當成每週都上）", "問清楚上哪幾週；隔週對開請在該筆 entry 的 mark 或 weekType 寫「單週／雙週」。", lessons.filter((l) => PARTIAL_WEEK_RE.test(`${l.course} ${l.mark ?? ""}`))],
    ["課名像輔導課、但不在 tutoringPeriods 節次", "確認這是不是輔導課；是的話調整 tutoringPeriods，或確認它的鐘點費和一般課相同。", lessons.filter((l) => TUTORING_NAME_RE.test(l.course) && !tutoring.has(l.period))],
    ["班級課表和教師課表的單雙週說法不同（網站採班級端）", "回原始資料確認哪一邊對，修正轉檔後重跑。", model.sourceConflicts.filter((c) => c.type === "week-mismatch").map((c) => ({ ...c, weekType: `班${c.classWeek || "每週"}／師${c.teacherWeek || "每週"}` }))],
  ].map(([title, hint, list]) => ({ title, hint, rows: group(list) }));

  // 報告要能直接給人看：遮掉課名裡的教師姓名，並跳脫會弄亂表格的字元。
  const safe = (text) => maskTeacherNames(model, text).replace(/[|\\`*_<>]/g, (c) => `\\${c}`);
  const table = ({ title, hint, rows }) => [
    `### ${title}（${rows.reduce((n, r) => n + r.count, 0)} 堂）`,
    hint,
    ...(rows.length ? ["", "| 課名 | 堂數 | 教師人數 | 範例 |", "|---|---|---|---|", ...rows.map((r) => `| ${safe(r.course)} | ${r.count} | ${r.teachers.size} | ${safe([...r.samples].join("、"))} |`)] : ["", "（無）"]),
  ].join("\n");
  const body = [
    `# 特殊課判讀報告：${safe(clean(raw?.meta?.school))} ${safe(clean(raw?.meta?.term_label || raw?.meta?.term))}`,
    `共 ${lessons.length} 堂。以下是網站目前的判斷；請逐類向使用者說明證據，同意或修正後再改設定。`,
    "## 網站目前的判斷",
    ...sections.map(table),
    "## 需要對照課程計畫書或問使用者的可疑項目",
    ...suspicious.map(table),
    `### 設定了、但課表沒有出現的跑班課名（${unused.length} 個）`,
    unused.length ? unused.map((name) => `- ${safe(name)}`).join("\n") : "（無）",
  ].join("\n\n");
  const fingerprint = createHash("sha256").update(JSON.stringify(raw)).update("\0").update(configSource).digest("hex").slice(0, 16);
  return { sections, suspicious, unused, markdown: `${body}\n\n報告指紋：${fingerprint}\n`, fingerprint };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fallback = ["../public/schedules.local.json", "../public/schedules.json"].map((p) => fileURLToPath(new URL(p, import.meta.url))).find(existsSync);
  const path = process.argv[2] ?? fallback;
  process.stdout.write(specialLessonReport(JSON.parse(readFileSync(path, "utf8"))).markdown);
}
