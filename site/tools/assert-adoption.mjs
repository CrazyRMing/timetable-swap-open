// 導入完成閘門：有真實課表（site/public/schedules.local.json）時，導入流程每一步都要留下紀錄，npm test 才會通過。
// 紀錄放在 repo 根目錄的 adoption.local.json（已被 .gitignore 排除、不會被部署），格式見 docs/改造成你的學校.md 的「導入紀錄」。
// 用範本課表（沒有 schedules.local.json）時只跑自我檢查。
// ponytail: 閘門只能檢查紀錄完整、格式像真的、和目前課表與設定一致；它證明不了 AI 真的讀過計畫書或使用者真的同意過，
// 這部分靠 AGENTS.md 的「不可代答」規則。要更強只能讓使用者自己簽核（例如由使用者本人執行確認指令），目前不做。
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { normalizeScheduleData, planEntryYear, splitLabel, validateScheduleData } from "../public/model.js";
import { SCHOOL_CONFIG } from "../public/school-config.js";
import { specialLessonReport } from "./report-special-lessons.mjs";

// 開工必問、課表與課程計畫書查不到的事：每一項都要記下使用者的回答（「沒有」也要寫）。
export const REQUIRED_ANSWERS = {
  tutoring: "輔導課／第八節／早自習是哪幾節、有沒有另一份課表",
  saturday: "週六有沒有課、有沒有另一份課表",
  mixedSwap: "輔導課能不能和一般課混調",
  schoolRules: "有沒有特殊課務或調代課要求（學校自己的規定）",
  calendar: "行事曆：第 1 週週一日期（拿不到就寫「估計：日期」）",
  sitePassword: "要不要網站進入密碼（只寫要不要，不寫密碼）",
  domainLogin: "要不要 Google 帳號登入（學校網域或指定帳號）",
  bugReport: "要不要提供校內回報信箱，讓同仁回報校內調課問題（只寫要不要）",
  deploy: "部署到哪裡",
};
const GRADE = ["", "高一", "高二", "高三"];
// 佔位文字：空白、…、...、TODO、待填、範例值、單一符號。
// 文件範例原文（含「…」、「要／不要」）也算佔位，要換成真的內容。
const placeholder = (value) => { const text = String(value ?? "").trim(); return !text || /^[.。\-_?？x＿\s]*$/i.test(text) || /…|\.\.\.|要／不要|TODO|待填|待補|範例|placeholder/i.test(text); };
const realDate = (value, today) => /^\d{4}-\d{2}-\d{2}$/.test(String(value)) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value && value <= today;

// ponytail: 「今天」固定用臺灣時間（UTC+8），使用者在凌晨確認也不會被當成未來日期；其他時區的學校要改這裡。
const taiwanToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

export function adoptionGaps(record, raw, config = SCHOOL_CONFIG, { today = taiwanToday(), fingerprint } = {}) {
  if (!record) return ["缺 adoption.local.json：照 docs/改造成你的學校.md「導入紀錄」建立。"];
  const validation = validateScheduleData(raw);
  if (!validation.ok) return [`課表沒通過驗證：${validation.errors.slice(0, 3).join(" ")}（node site/tools/validate-schedule.mjs 看完整清單），先修好課表。`];
  fingerprint ??= specialLessonReport(raw).fingerprint; // 驗證通過才算指紋
  const gaps = [];
  if (!config.schoolName || config.schoolName === "示範高中") gaps.push("school-config.js 的 schoolName 還是範本值。");

  // 年級：班級碼第一碼依 gradeByClassPrefix 對應；特殊班級（irregularClassPattern）不算。對應不到的一般班級要先補設定，不能略過。
  const irregular = config.irregularClassPattern ? new RegExp(config.irregularClassPattern) : null;
  const codes = (raw?.classes ?? []).map((c) => splitLabel(c.label).code || String(c.code ?? "")).filter((code) => code && !irregular?.test(code));
  const annual = new Set((config.annualPlanClassPrefixes ?? []).map(String));
  const senior = codes.filter((code) => !annual.has(code.charAt(0)));
  const hasAnnual = senior.length < codes.length;
  const unmapped = senior.filter((code) => !config.gradeByClassPrefix?.[code.charAt(0)]);
  if (unmapped.length) gaps.push(`班級碼對應不到年級（${unmapped.slice(0, 5).join("、")}${unmapped.length > 5 ? "…" : ""}）：補 gradeByClassPrefix，或確認是特殊班級後補 irregularClassPattern。`);
  const grades = [...new Set(senior.map((code) => config.gradeByClassPrefix?.[code.charAt(0)]).filter(Boolean))].sort();
  if (!grades.length && !hasAnnual) gaps.push("沒有任何班級對應到年級：檢查班級 label 的班級碼（例如「401｜一年一班」）與 gradeByClassPrefix。");

  const termYear = Number.parseInt(String(raw?.meta?.term ?? ""), 10);
  if (!Number.isInteger(termYear)) gaps.push("課表 meta.term 沒有學年度（例如 \"115,1\"），算不出各年級該用哪一年的課程計畫書。");
  const plans = Array.isArray(record.curriculumPlans) ? record.curriculumPlans : [];
  const checkEvidence = (plan, name) => {
    if (placeholder(plan.source) || !/^(https?:\/\/\S+|使用者提供[:：]\s*\S+)/.test(String(plan.source).trim())) gaps.push(`${name}的 source 要是網址，或「使用者提供：檔名」。`);
    if (placeholder(plan.evidence) || String(plan.evidence).trim().length < 15) gaps.push(`${name}缺 evidence（從資料讀到的選修／跑班／分組／彈性學習課名，以及和課表比對的結果，一兩句即可）。`);
  };
  for (const grade of grades) {
    const label = GRADE[grade] ?? `${grade} 年級`;
    const want = planEntryYear(termYear, grade);
    const plan = plans.find((p) => p?.grade === grade);
    if (!plan) { gaps.push(`課程計畫書：缺${label}（應查 ${want ?? "?"} 學年度入學）的紀錄。`); continue; }
    if (plan.entryYear !== want) gaps.push(`課程計畫書：${label}應用 ${want} 入學的計畫書，紀錄寫的是 ${plan.entryYear}。`);
    checkEvidence(plan, `課程計畫書：${label}`);
  }

  if (hasAnnual) {
    const plan = plans.find((p) => p?.schoolYear !== undefined);
    if (!plan) gaps.push(`學校課程計畫（國中小）：缺 ${termYear || "?"} 學年度的紀錄。`);
    else {
      if (plan.schoolYear !== termYear) gaps.push(`學校課程計畫（國中小）：應用 ${termYear} 學年度，紀錄寫的是 ${plan.schoolYear}。`);
      // 網路與學校都拿不到時，可改用老師提供的課務資料，source 寫「使用者提供：檔名」。
      checkEvidence(plan, "學校課程計畫（國中小）");
    }
  }

  const hasWeekTypes = normalizeScheduleData(raw).lessons.some((lesson) => lesson.weekType);
  const anchor = raw?.extensions?.weekCalendar?.anchorDate;
  const anchorWeek = raw?.extensions?.weekCalendar?.anchorWeek;
  if (anchorWeek !== undefined && !(Number.isInteger(anchorWeek) && anchorWeek >= 1)) gaps.push("extensions.weekCalendar.anchorWeek 要是 1 以上的整數（通常是 1）。");
  if (hasWeekTypes && !(realDate(anchor, "9999-12-31") && new Date(`${anchor}T00:00:00Z`).getUTCDay() === 1)) gaps.push("課表有單雙週的課，但 extensions.weekCalendar.anchorDate 不是有效的週一日期：分不出哪一週是單週。");

  if (record.specialLessonReport !== fingerprint) gaps.push(`特殊課報告：跑 node site/tools/report-special-lessons.mjs，把判斷與證據講給使用者確認後，specialLessonReport 填報告指紋（目前是 ${fingerprint}）。課表或 school-config.js 改過就要重跑、重新確認。`);
  if (!realDate(record.classificationConfirmedAt, today)) gaps.push("classificationConfirmedAt：使用者確認分類的實際日期（YYYY-MM-DD，不可是未來）。使用者明確同意後才填。");

  const answers = record.answers ?? {};
  for (const [key, question] of Object.entries(REQUIRED_ANSWERS)) {
    if (placeholder(answers[key])) gaps.push(`answers.${key}：還沒問使用者「${question}」（使用者說沒有就寫「沒有」）。`);
  }
  return gaps;
}

// 自我檢查：用自己的虛構設定，不受這所學校的 school-config.js 影響。
const config = { schoolName: "測試高中", gradeByClassPrefix: { 4: 1, 6: 3 }, irregularClassPattern: "^9" };
const day = (entry) => ({ days: [{ name: "一", periods: [{ period: "第一節", entries: [entry] }] }] });
const raw = { meta: { term: "115,1" }, classes: [
  { label: "401｜一年一班", schedule: day({ course: "國文", teacher: "甲" }) }, { label: "601｜三年一班", schedule: { days: [] } }, { label: "901｜社團", schedule: { days: [] } },
], teachers: [{ label: "T01｜甲", schedule: { days: [] } }] };
const opts = { today: "2026-12-17", fingerprint: "f" };
const full = {
  curriculumPlans: [
    { grade: 1, entryYear: 115, source: "https://course.k12ea.gov.tw/x", evidence: "多元選修 6 門，課表週三 5、6 節並排，判為跑班" },
    { grade: 3, entryYear: 113, source: "使用者提供：113入學課程計畫.pdf", evidence: "彈性學習各班各自上，不是跑班；選修週四並排" },
  ],
  specialLessonReport: "f",
  classificationConfirmedAt: "2026-12-17",
  answers: Object.fromEntries(Object.keys(REQUIRED_ANSWERS).map((key) => [key, "沒有"])),
};
const gapsOf = (patch, rawPatch = raw) => adoptionGaps({ ...full, ...patch }, rawPatch, config, opts).join("\n");
assert.equal(gapsOf({}), "", "紀錄完整時不應有缺口");
assert.equal(adoptionGaps(null, raw, config, opts).length, 1);
assert.match(gapsOf({ curriculumPlans: [{ ...full.curriculumPlans[0], entryYear: 114 }] }), /高一應用 115[\s\S]*缺高三/, "入學年對錯、缺年級都要抓到");
assert.match(gapsOf({ curriculumPlans: full.curriculumPlans.map((p) => ({ ...p, source: "…", evidence: "..." })) }), /source[\s\S]*evidence/, "佔位文字不算");
assert.match(gapsOf({ curriculumPlans: full.curriculumPlans.map((p) => ({ ...p, source: "https://course.k12ea.gov.tw/…" })) }), /source/, "文件範例原文不算");
assert.match(gapsOf({ answers: { ...full.answers, sitePassword: "要／不要（不寫密碼）" } }), /sitePassword/, "文件範例原文不算");
assert.match(gapsOf({}, { ...raw, classes: raw.classes.map((c) => ({ ...c, label: c.label.replace(/^\d+/, "") })) }), /沒有任何班級對應到年級|驗證/, "沒有班級碼不可跳過課程計畫書檢查");
assert.match(gapsOf({}, { ...raw, teachers: [] }), /課表沒通過驗證/, "先驗證課表結構");
assert.match(adoptionGaps(full, { meta: {}, classes: [{ label: 5 }] }, config, { today: "2026-12-17" }).join(), /課表沒通過驗證/, "沒給指紋、課表又壞掉時也不能在驗證前崩潰");
assert.match(gapsOf({}, { ...raw, extensions: { weekCalendar: { anchorDate: "2026-08-31", anchorWeek: -1 } } }), /anchorWeek/, "anchorWeek 要是正整數");
for (const bad of [true, [1], "1"]) assert.match(gapsOf({}, { ...raw, extensions: { weekCalendar: { anchorDate: "2026-08-31", anchorWeek: bad } } }), /anchorWeek/, "anchorWeek 型別要是數字");
assert.match(taiwanToday(), /^\d{4}-\d{2}-\d{2}$/);
assert.match(gapsOf({ classificationConfirmedAt: "2099-99-99" }), /classificationConfirmedAt/, "不存在或未來的日期不算");
assert.match(gapsOf({ classificationConfirmedAt: "2027-01-01" }), /classificationConfirmedAt/);
assert.match(gapsOf({ specialLessonReport: "old" }), /特殊課報告/);
assert.match(gapsOf({ answers: { ...full.answers, tutoring: "…", deploy: "TODO" } }), /answers\.tutoring[\s\S]*answers\.deploy/);
assert.match(gapsOf({}, { ...raw, classes: [...raw.classes, { label: "501｜二年一班", schedule: { days: [] } }] }), /對應不到年級（501）/, "對應不到年級的一般班級不可略過");
const weekly = { ...raw, classes: [{ label: "401｜一年一班", schedule: day({ course: "化學", teacher: "甲", mark: "單週" }) }] };
assert.match(gapsOf({}, weekly), /anchorDate/, "有單雙週就要有行事曆起點");
assert.match(gapsOf({}, { ...weekly, extensions: { weekCalendar: { anchorDate: "2026-09-02" } } }), /週一/, "週次起點要是週一");
assert.doesNotMatch(gapsOf({}, { ...weekly, extensions: { weekCalendar: { anchorDate: "2026-08-31" } } }), /anchorDate/);

// 國中小：只要一筆當學年度的紀錄；完全中學兩邊都要。
const junior = { ...config, annualPlanClassPrefixes: ["7"] };
const juniorRaw = { ...raw, classes: [{ label: "701｜七年一班", schedule: day({ course: "國文", teacher: "甲" }) }] };
const annualPlan = { schoolYear: 115, source: "使用者提供：115學校課程計畫.pdf", evidence: "社團週三第七節跨班；英語八年級分組" };
const juniorGaps = (plans, data = juniorRaw) => adoptionGaps({ ...full, curriculumPlans: plans }, data, junior, opts).join("\n");
assert.equal(juniorGaps([annualPlan]), "", "國中小一份當學年度計畫即可");
assert.match(juniorGaps([]), /缺 115 學年度/);
assert.match(juniorGaps([{ ...annualPlan, schoolYear: 114 }]), /應用 115 學年度/);
assert.match(juniorGaps([{ ...annualPlan, source: "…" }]), /source/);
assert.match(juniorGaps([annualPlan], { ...raw, classes: [...raw.classes, ...juniorRaw.classes] }), /缺高一/, "完全中學高中部仍要依入學年查");

const localPath = fileURLToPath(new URL("../public/schedules.local.json", import.meta.url));
if (existsSync(localPath)) {
  const recordPath = fileURLToPath(new URL("../../adoption.local.json", import.meta.url));
  const record = existsSync(recordPath) ? JSON.parse(readFileSync(recordPath, "utf8")) : null;
  const gaps = adoptionGaps(record, JSON.parse(readFileSync(localPath, "utf8")));
  if (gaps.length) {
    console.error(`導入流程還沒完成（${gaps.length} 項）：\n- ${gaps.join("\n- ")}`);
    process.exit(1);
  }
}
console.log("assert-adoption ok");
