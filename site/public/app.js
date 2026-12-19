import { setupBugReport } from "./bug-report.js";
import {
  DAY_ORDER,
  PERIODS,
  VISIBLE_DAYS,
  createZip,
  dateRange,
  dateToDay,
  isEighthPeriodOpen,
  lessonKindLabel,
  enumerateMultiChains,
  findCandidates,
  homeroomTeacherCodes as getHomeroomTeacherCodes,
  isRunningCourse,
  lessonDisplay,
  lessonsAt,
  maskTeacherNames,
  materializeMultiPlan,
  multiChainLayers, multiChainMoves,
  multiChainProgress, legSignature,
  normalizeScheduleData,
  reservedSlotKey,
  sortDatedOverlays,
  slotKey,
  validateScheduleData,
  weekInfoForDate,
  isIrregularClassCode,
} from "./model.js";
import { SCHOOL_CONFIG } from "./school-config.js";

const $ = (id) => document.getElementById(id);
const DAY_LABELS = { 一: "週一", 二: "週二", 三: "週三", 四: "週四", 五: "週五", 六: "週六" };
const DEFAULT_EXCHANGE_DAYS = VISIBLE_DAYS.filter((day) => day !== "六");
// 學校專屬設定（教師選單、預設教師、學校名稱等）集中在 school-config.js。
const MENU_TEACHER_CODES = new Set(SCHOOL_CONFIG.teacherMenuCodes);
const DEFAULT_TEACHER_CODE = SCHOOL_CONFIG.defaultTeacherCode;
let multiAngleRenderTimer = 0;
const state = {
  model: null,
  currentTeacherCode: "",
  boardTeacherCode: "",
  currentTeacherSearch: "",
  allTeachersUnlocked: false,
  startDate: "",
  endDate: "",
  startPeriod: 1,
  endPeriod: 8,
  tasks: [],
  activeTaskId: "",
  selectedTaskIds: new Set(),
  teacherFilter: new Set(),
  teacherFilterSearch: "",
  exchangeDays: new Set(DEFAULT_EXCHANGE_DAYS),
  exchangeDayOverrides: new Set(),
  showMulti: false,
  showSubstitute: false,
  showSwap: true,
  showMutual: false,
  multiAngleFilter: "min",
  selectedCandidateKeys: new Set(),
  candidatePlanDates: new Map(),
  planDateCursor: new Map(),
  conflictOpenKey: "",
  officeView: false,
  officeTeacher: "", // 全局視角只看和這位老師的調課（空字串＝全部）
  proposals: [],
  events: [],
  multiSearchCache: new Map(),
  candidateSearchCache: new Map(),
  multiPathSelections: new Map(),
  multiFailedBranches: [],
  activeWeekStart: "",
  substitutePoolSource: "class",
  homeroomSelections: {},
};

function installScheduleData(raw) {
  const validation = validateScheduleData(raw);
  if (!validation.ok) throw new Error(validation.errors.join(" "));
  const nextModel = normalizeScheduleData(raw);
  if (!nextModel.teachers.length || !nextModel.lessons.length) {
    throw new Error("課表驗證通過，但沒有可用的教師或課程資料。");
  }
  const preferred = nextModel.teachers.find((teacher) => teacher.code === DEFAULT_TEACHER_CODE);
  if (!nextModel.teachers.some((teacher) => teacher.code === state.currentTeacherCode)) {
    state.currentTeacherCode = preferred?.code ?? nextModel.teachers[0].code;
  }
  state.boardTeacherCode = state.currentTeacherCode;
  state.model = nextModel;
  state.endPeriod = availablePeriods().at(-1) ?? 7;
  return validation;
}

function updateScheduleSummary() {
  if (!state.model) return;
  $("snapshotBadge").textContent = `${state.model.snapshot.termLabel || "課表快照"} · ${state.model.teachers.length} 位教師`;
  $("dataStatus").textContent = ""; // 學期與教師人數已在上方標籤，這裡只留操作訊息
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function todayValue() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function addDays(dateValue, days) {
  const date = new Date(`${dateValue}T12:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function weekStartForDate(dateValue) {
  if (!dateValue) return "";
  const date = new Date(`${dateValue}T12:00:00`);
  const day = date.getDay() || 7;
  date.setDate(date.getDate() - day + 1);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function weekStarts() {
  const rangeDates = state.startDate && state.endDate ? dateRange(state.startDate, state.endDate) : [];
  const dates = rangeDates.length ? rangeDates : state.tasks.map((task) => task.date).filter(Boolean);
  const fallback = state.startDate || dates[0] || state.model?.weekCalendar?.anchorDate || todayValue();
  const starts = [...new Set((dates.length ? dates : [fallback]).map(weekStartForDate))].sort();
  return starts.length ? starts : [weekStartForDate(fallback)];
}

function weekDateForDay(weekStart, day) {
  const index = DAY_ORDER.indexOf(day);
  return index < 0 ? "" : addDays(weekStart, index);
}

function shortDate(dateValue) {
  return dateValue ? `${Number(dateValue.slice(5, 7))}/${Number(dateValue.slice(8, 10))}` : "";
}

function taskDisplayNumber(taskId) {
  const index = state.tasks.slice().sort((a, b) => `${a.date}|${a.lesson.period}|${a.id}`.localeCompare(`${b.date}|${b.lesson.period}|${b.id}`)).findIndex((task) => task.id === taskId);
  return index < 0 ? "" : String(index + 1);
}

function formatDate(dateValue) {
  if (!dateValue) return "尚未選擇日期";
  const day = dateToDay(dateValue);
  const week = weekInfoForDate(state.model, dateValue);
  const weekText = week ? `／第${week.weekNumber}週／${week.label}` : "";
  return `${dateValue}（${DAY_LABELS[day] ?? `週${day}`}${weekText}）`;
}

function boardDateForDay(day, preferredDate = "") {
  if (preferredDate && dateToDay(preferredDate) === day) return preferredDate;
  const rangeDate = dateRange(state.startDate, state.endDate).find((date) => dateToDay(date) === day);
  if (rangeDate) return rangeDate;
  return state.model?.lessons.find((lesson) => lesson.date && lesson.day === day)?.date ?? "";
}

function boardDays() {
  return VISIBLE_DAYS.filter((day) => state.exchangeDays.has(day));
}

function syncExchangeDayFilter() {
  document.querySelectorAll("#exchangeDayFilter [data-exchange-day]").forEach((input) => {
    input.checked = state.exchangeDays.has(input.dataset.exchangeDay);
  });
}

function candidateExchangeDays(task) {
  const selectedDays = new Set(state.exchangeDays);
  if (task?.lesson?.day !== "六") return selectedDays;
  const optedInOtherDays = [...state.exchangeDayOverrides].some((day) => day !== "六" && selectedDays.has(day));
  return optedInOtherDays ? selectedDays : new Set(["六"]);
}

function formatTime(value) {
  return new Date(value).toLocaleString("zh-TW", { hour12: false });
}

function getTeacherName(code) {
  return state.model?.teachers.find((teacher) => teacher.code === code)?.name ?? code;
}

function currentTeacher() {
  return state.model?.teachers.find((teacher) => teacher.code === state.currentTeacherCode);
}

function availableTeachers() {
  if (!state.model) return [];
  const limited = state.model.teachers.filter((teacher) => MENU_TEACHER_CODES.has(teacher.code));
  // 設定的名單為空、或在這份課表裡一位都找不到時，列出全部教師（避免換課表後選單變空）。
  return state.allTeachersUnlocked || !limited.length ? state.model.teachers : limited;
}

function candidateTeacherCodes() {
  return new Set((state.model?.teachers ?? []).map((teacher) => teacher.code));
}

// 科目規則表（科目→領域）放在 school-config.js 的 subjectRules，第一個符合者勝出。
// 班會、社團、彈性課程、專題實作等跨科課程不在表內，改由授課教師的主科判定（見 taskSubjectKeys）。
const SUBJECT_RULES = SCHOOL_CONFIG.subjectRules;
const SUBJECT_DOMAINS = new Map(SUBJECT_RULES.map(([subject, domain]) => [subject, domain]));

// 回傳明確的學科名稱；班會、社團、彈性課程等非學科課回傳空字串。
function knownSubjectKey(course) {
  const value = String(course ?? "");
  return SUBJECT_RULES.find(([, , pattern]) => pattern.test(value))?.[0] ?? "";
}

function subjectKey(course) {
  return knownSubjectKey(course) || String(course ?? "");
}

// 領域：同領域的科目互通（例如化學／物理／生物同屬自然）。
function subjectDomain(course) {
  return SUBJECT_DOMAINS.get(knownSubjectKey(course)) ?? "";
}

function substituteTeacherPoolCodes(task) {
  if (!task?.lesson || !state.model) return new Set();
  const classLessons = state.model.lessonsByClass.get(task.lesson.classCode) ?? [];
  const codes = new Set(classLessons.map((lesson) => lesson.teacherCode).filter(Boolean));
  if (state.substitutePoolSource === "subject") {
    const wanted = taskSubjectKeys(task);
    const domains = new Set([...wanted].map((key) => SUBJECT_DOMAINS.get(key)).filter(Boolean));
    const sameSubject = state.model.lessons.filter((lesson) => lesson.teacherCode && (wanted.has(subjectKey(lesson.course)) || domains.has(subjectDomain(lesson.course))));
    return new Set(sameSubject.map((lesson) => lesson.teacherCode));
  }
  return codes;
}

// 課務的科目：學科課看課名；班會、社團、彈性課程等非學科課，改用授課教師本人最常教的科目。
function taskSubjectKeys(task) {
  const own = knownSubjectKey(task.lesson.course);
  if (own) return new Set([own]);
  const counts = new Map();
  state.model.lessons
    .filter((lesson) => lesson.teacherCode === task.lesson.teacherCode)
    .forEach((lesson) => { const key = knownSubjectKey(lesson.course); if (key) counts.set(key, (counts.get(key) ?? 0) + 1); });
  const top = Math.max(0, ...counts.values());
  return top ? new Set([...counts].filter(([, count]) => count === top).map(([key]) => key)) : new Set([subjectKey(task.lesson.course)]);
}

// 同科目優先，其次同領域。
function exactSubjectTeacherCodes(task) {
  if (!task?.lesson) return new Set(); // 確定後回到主畫面時沒有選中的課務
  const wanted = taskSubjectKeys(task);
  return new Set(state.model.lessons.filter((lesson) => lesson.teacherCode && wanted.has(subjectKey(lesson.course))).map((lesson) => lesson.teacherCode));
}

function matchesTeacherSearch(teacher, search) {
  return teacher.name.includes(search) || teacher.code.includes(search);
}

// 搜尋到的老師直接勾選，不必再到「＋教師」清單勾一次。
function setTeacherSearch(value) {
  state.teacherFilterSearch = value;
  state.candidateSearchCache.clear();
  const search = value.trim();
  if (state.showSubstitute && search) {
    state.model.teachers.filter((teacher) => matchesTeacherSearch(teacher, search)).forEach((teacher) => state.teacherFilter.add(teacher.code));
  }
  renderAll();
}

function substituteTeacherCodes(task) {
  const codes = substituteTeacherPoolCodes(task);
  const search = state.showSubstitute ? state.teacherFilterSearch.trim() : "";
  if (search) {
    state.model.teachers
      .filter((teacher) => matchesTeacherSearch(teacher, search))
      .forEach((teacher) => codes.add(teacher.code));
  }
  return codes;
}

function orderedSubstituteTeacherCodes(task) {
  const pool = substituteTeacherPoolCodes(task);
  if (state.substitutePoolSource === "subject") {
    const exact = exactSubjectTeacherCodes(task);
    return [...pool].sort((left, right) => Number(exact.has(right)) - Number(exact.has(left)));
  }
  const homeroom = (state.model?.lessonsByClass.get(task?.lesson?.classCode) ?? [])
    .filter((lesson) => /班會|班級活動/.test(lesson.course ?? "") && lesson.teacherCode)
    .map((lesson) => lesson.teacherCode);
  const selected = state.homeroomSelections[task?.lesson?.classCode] ?? "";
  const priority = selected ? [selected, ...homeroom.filter((code) => code !== selected)] : homeroom;
  return [...new Set([...priority, ...pool])];
}

function homeroomTeacherCodes(task) {
  return getHomeroomTeacherCodes(state.model, task?.lesson?.classCode);
}

function homeroomSettings() {
  return (state.model?.classes ?? [])
    .map((item) => ({ classCode: item.code, classLabel: item.label, teachers: getHomeroomTeacherCodes(state.model, item.code) }))
    .filter((item) => item.teachers.length > 1);
}

function renderHomeroomSettingsControls() {
  const panel = document.querySelector(".controls-panel");
  if (!panel) return;
  const settings = homeroomSettings();
  let section = $("homeroomSettingsControls");
  if (!settings.length) {
    section?.remove();
    return;
  }
  if (!section) {
    panel.insertAdjacentHTML("beforeend", '<details id="homeroomSettingsControls" class="subject-override-controls"><summary>班導師</summary><div id="homeroomSettingsList"></div></details>');
    section = $("homeroomSettingsControls");
    section.addEventListener("change", (event) => {
      const select = event.target.closest("[data-homeroom-class]");
      if (!select) return;
      state.homeroomSelections[select.dataset.homeroomClass] = select.value;
      state.candidateSearchCache.clear();
      saveDraft();
      renderAll();
    });
  }
  const list = $("homeroomSettingsList");
  list.innerHTML = settings.map((item) => `<label class="homeroom-setting"><span>${escapeHtml(item.classCode)} ${escapeHtml(item.classLabel)}</span><select data-homeroom-class="${escapeHtml(item.classCode)}"><option value="">班會教師都優先</option>${item.teachers.map((code) => `<option value="${escapeHtml(code)}">${escapeHtml(getTeacherName(code))}</option>`).join("")}</select></label>`).join("");
  settings.forEach((item) => {
    const select = list.querySelector(`[data-homeroom-class="${CSS.escape(item.classCode)}"]`);
    if (select) select.value = state.homeroomSelections[item.classCode] ?? "";
  });
}

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await window.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// 整個網站的進入密碼（前端門檻，不是安全機制：懂技術的人仍讀得到課表檔）。school-config 的 sitePasswordDigest：
//   ""＝不需要密碼；"first-use"＝這台電腦第一次輸入的密碼就是之後的密碼（存在這個瀏覽器）；64 位十六進位＝固定密碼的 SHA-256。
const SITE_PASSWORD_KEY = "site-password-digest";
function siteGateDecision(mode, stored, digest) {
  if (!mode) return "open";
  const expected = mode === "first-use" ? stored : mode;
  if (!expected) return "set";
  return digest === expected ? "ok" : "wrong";
}

async function passSiteGate() {
  const mode = SCHOOL_CONFIG.sitePasswordDigest ?? "";
  if (!mode) return;
  const read = (store) => { try { return store.getItem(SITE_PASSWORD_KEY) ?? ""; } catch { return ""; } };
  const write = (store, value) => { try { store.setItem(SITE_PASSWORD_KEY, value); } catch { /* 瀏覽器不給存：下次開啟會再問一次 */ } };
  const stored = read(localStorage);
  const expected = mode === "first-use" ? stored : mode;
  if (expected && read(sessionStorage) === expected) return; // 這個分頁已經輸入過
  const first = !expected;
  const dialog = document.createElement("dialog");
  dialog.className = "app-dialog";
  dialog.innerHTML = `<form><h2>${first ? "設定進入密碼" : "輸入密碼"}</h2><p class="help-copy">${first ? "這台電腦第一次開啟：現在輸入的密碼，就是之後在這台電腦開啟本網站的密碼。" : "請輸入進入密碼。"}</p><label class="field">密碼<input type="password" required autocomplete="${first ? "new-password" : "current-password"}"></label><p class="help-copy" role="status"></p><div class="dialog-actions"><button class="button button-primary">${first ? "設定並進入" : "進入"}</button></div>${mode === "first-use" ? '<p class="help-copy">忘記密碼：清除這個網站的瀏覽器資料就能重設，但已存的安排也會一起清掉，請先「下載安排」備份。</p>' : ""}</form>`;
  dialog.addEventListener("cancel", (event) => event.preventDefault()); // 不能按 Esc 跳過
  document.body.append(dialog);
  dialog.showModal();
  await new Promise((resolve) => dialog.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = dialog.querySelector("input");
    const digest = await sha256Hex(input.value);
    const decision = siteGateDecision(mode, stored, digest);
    if (decision === "wrong") {
      dialog.querySelector("[role=status]").textContent = "密碼錯誤";
      input.select();
      return;
    }
    if (decision === "set") write(localStorage, digest);
    write(sessionStorage, digest);
    dialog.close();
    dialog.remove();
    resolve();
  }));
}

function taskKey(date, lesson) {
  return `${date}::${lesson.id}`;
}

function slotInRange(date, period) {
  if (!state.startDate || !state.endDate || date < state.startDate || date > state.endDate) return false;
  if (date === state.startDate && period < Number(state.startPeriod)) return false;
  if (date === state.endDate && period > Number(state.endPeriod)) return false;
  return true;
}

function getTasks() {
  if (!state.model || !state.currentTeacherCode) return [];
  const tasks = [];
  for (const date of dateRange(state.startDate, state.endDate)) {
    const day = dateToDay(date);
    if (!VISIBLE_DAYS.includes(day)) continue;
    for (const period of availablePeriods()) {
      if (!slotInRange(date, period)) continue;
      const lesson = lessonsAt(state.model, state.currentTeacherCode, day, period, date)[0];
      if (!lesson) continue;
      if (!isEighthPeriodOpen(state.model, date, period)) continue;
      tasks.push({ id: taskKey(date, lesson), date, lesson });
    }
  }
  return tasks;
}

function availablePeriods() {
  const periods = new Set(state.model?.lessons.map((lesson) => lesson.period) ?? []);
  return PERIODS.filter((period) => periods.has(period));
}

function getTask(taskId) {
  return state.tasks.find((task) => task.id === taskId) ?? null;
}

function getTaskProposal(taskId) {
  return state.proposals.find((proposal) => proposal.targetTaskId === taskId && !["reverted", "failed"].includes(proposal.status)) ?? null;
}

function proposalCandidates(proposal) {
  if (Array.isArray(proposal?.candidates)) return proposal.candidates;
  return proposal?.candidate ? [proposal.candidate] : [];
}

function displayProposalCandidates(proposal) {
  const candidates = proposalCandidates(proposal);
  if (proposal?.status !== "confirmed") return candidates;
  const finalCandidate = candidates[proposal.finalCandidateIndex ?? 0];
  return finalCandidate ? [finalCandidate] : [];
}

function proposalBoardTeacherCode(proposal) {
  if (!proposal) return state.currentTeacherCode;
  const candidates = displayProposalCandidates(proposal);
  // 多角調的整條調課鏈畫在自己的週課表上。
  if (candidates.length !== 1 || candidates[0]?.type === "多角調") return state.currentTeacherCode;
  const teacherCode = candidates[0]?.teacher?.code;
  return teacherCode && teacherCode !== "__school_assignment__" ? teacherCode : state.currentTeacherCode;
}

function candidateKey(candidate) {
  const legs = (candidate.legs ?? candidate.chain ?? []).map((step) => `${step.leftTeacher?.code ?? step.fromTeacher?.code ?? step.teacherCode ?? ""}:${step.rightTeacher?.code ?? step.toTeacher?.code ?? ""}:${step.leftLesson?.id ?? step.fromLesson?.id ?? step.covers?.id ?? ""}:${step.rightLesson?.id ?? step.toLesson?.id ?? ""}:${step.day ?? ""}:${step.period ?? ""}`).join(",");
  return [candidate.type, candidate.angle ?? "", candidate.teacher?.code, candidate.reciprocal?.id ?? "", legs].join("|");
}

function multiRootKey(candidate) {
  return candidate.multiRootKey ?? candidateKey(candidate);
}

function taskStatusClass(taskId) {
  const proposal = getTaskProposal(taskId);
  if (!proposal) return "pending-task";
  if (proposal.status === "confirmed") return "confirmed-task";
  if (proposal.status === "confirming") return "confirming-task";
  return "pending-task";
}

function statusForTask(taskId) {
  const proposal = getTaskProposal(taskId);
  if (!proposal) return { className: "", label: "待處理", cellLabel: "", typeTag: "", statusWord: "待處理" };
  const candidates = proposalCandidates(proposal);
  const primary = candidates[proposal.finalCandidateIndex ?? 0] ?? candidates[0] ?? {};
  const prefix = primary.type === "代課" ? "substitute" : "exchange";
  if (proposal.status === "confirmed") return { className: `confirmed-${prefix}`, label: confirmedTaskLabel(primary), cellLabel: confirmedCellLabel(primary), typeTag: candidateTypeTag(primary), statusWord: "已處理" };
  if (proposal.status === "failed") return { className: "failed", label: "協商失敗", cellLabel: "協商失敗", typeTag: "", statusWord: "協商失敗" };
  if (primary.type === "多角調") {
    // 格子上只寫確認進度，整條鏈點開後才看得到。
    const progress = chainProgressOf(proposal);
    const step = progress.allAgreed ? "全部同意，待定案" : `已同意 ${progress.confirmed}/${progress.total} 位`;
    return { className: `confirming-${prefix}`, label: `待確認：${primary.teacher?.name ?? ""}起的${candidateTypeTag(primary)}，${step}`, cellLabel: step, typeTag: candidateTypeTag(primary), statusWord: "待確認" };
  }
  // 待確認也寫出已選的日期（調課另加回補節次），例如「教師A 10/12(一)6」。
  const nameWithDates = (candidate) => {
    if (candidate.schoolAssignment) return "學校排代";
    const name = candidate.teacher?.name;
    if (!name || candidate.type === "代課") return name ?? "";
    const dates = [...new Set([...(candidate.plannedSegmentDates ?? []).flatMap((segment) => segment?.dates ?? []), ...(candidate.plannedDates ?? [])])].filter(Boolean).sort();
    const period = candidate.type === "調課" ? (candidate.reciprocal?.period ?? "") : "";
    return dates.length ? `${name} ${dates.map((date) => `${shortDate(date)}(${dateToDay(date)})${period}`).join("、")}` : name;
  };
  const names = [...new Set(candidates.map(nameWithDates).filter(Boolean))];
  const shown = names.slice(0, 2).join("、");
  const more = names.length > 2 ? ` 還有 ${names.length - 2} 位` : "";
  const label = `待確認${shown ? `：${shown}${more}` : ""}`;
  const tags = [...new Set(candidates.map(candidateTypeTag).filter(Boolean))];
  // 黃色底已表達「待確認」，格子上只寫詢問的對象與日期。
  // 多位老師各占一行（格子備註以 pre-line 顯示換行）。
  const cellLines = [...names.slice(0, 2), ...(names.length > 2 ? [`還有 ${names.length - 2} 位`] : [])];
  return { className: `confirming-${prefix}`, label, cellLabel: shown ? cellLines.join("\n") : "", typeTag: tags.length === 1 ? tags[0] : "", statusWord: "待確認" };
}

// 處理方式的簡稱，標在格子右上角：調、代、互代、N角調。
function candidateTypeTag(candidate) {
  if (!candidate) return "";
  if (candidate.schoolAssignment || candidate.type === "代課") return "代";
  if (candidate.type === "調課") return "調";
  if (candidate.type === "互代") return "互代";
  if (candidate.type === "多角調") return candidate.angle ? `${candidate.angle}角調` : "多角調";
  return "";
}

function cellTypeBadge(tag) {
  return tag ? `<span class="cell-type">${escapeHtml(tag)}</span>` : "";
}

// 格子上只寫對方與日期；處理方式改標在右上角。
function confirmedCellLabel(candidate) {
  if (candidate.schoolAssignment) return candidate.assignedTeacher?.name ? `${candidate.assignedTeacher.name}／學校排代` : "學校排代";
  const name = candidate.teacher?.name ?? "";
  if (candidate.type !== "調課") return name;
  const back = candidate.reciprocal;
  const date = back?.date ? ` ${shortDate(back.date)}(${dateToDay(back.date)})${back.period ?? ""}` : "";
  return `${name}${date}`;
}

function confirmedTaskLabel(candidate) {
  if (candidate.schoolAssignment) return candidate.assignedTeacher?.name ? `${candidate.assignedTeacher.name}（代）／學校排代` : "學校排代";
  const name = candidate.teacher?.name ?? "";
  if (candidate.type === "代課") return `${name}（代）`;
  if (candidate.type === "互代") return `${name}（互代）`;
  if (candidate.type === "多角調") return `${candidate.angle ?? ""}角調：${name}`;
  const back = candidate.reciprocal;
  const date = back?.date ? ` ${shortDate(back.date)}(${dateToDay(back.date)})${back.period ?? ""}` : "";
  return `調課：${name}${date}`;
}

function displayLines(lesson) {
  return lessonDisplay(lesson).map(escapeHtml);
}

function renderCellLines(lesson) {
  if (!lesson) return '';
  const [className, course, teacher, coTeaching] = displayLines(lesson);
  return `<span class="cell-line cell-class">${className}</span><span class="cell-line cell-course">${course}</span><span class="cell-line cell-teacher">${teacher}</span>${coTeaching ? `<span class="cell-line cell-co">${coTeaching.replace(/^協同：/, "")}</span><span class="cell-tag cell-tag-co">協同</span>` : ""}${lessonKindLabel(lesson) ? `<span class="cell-tag">${lessonKindLabel(lesson)}</span>` : ""}`;
}

function populateControls() {
  const teacherSelect = $("teacherSelect");
  const allTeachers = availableTeachers();
  const search = state.currentTeacherSearch.trim();
  const teachers = search
    ? allTeachers.filter((teacher) => teacher.name.includes(search) || teacher.code.includes(search))
    : allTeachers;
  const searchInput = $("teacherSelectSearch") ?? (() => {
    const input = document.createElement("input");
    input.id = "teacherSelectSearch";
    input.type = "search";
    input.placeholder = "輸入姓名或代碼搜尋";
    input.autocomplete = "off";
    teacherSelect.before(input);
    return input;
  })();
  searchInput.value = state.currentTeacherSearch;
  if (!allTeachers.some((teacher) => teacher.code === state.currentTeacherCode)) {
    state.currentTeacherCode = allTeachers.find((teacher) => teacher.code === DEFAULT_TEACHER_CODE)?.code ?? allTeachers[0]?.code ?? "";
  }
  teacherSelect.innerHTML = teachers.length
    ? teachers.map((teacher) => `<option value="${escapeHtml(teacher.code)}">${escapeHtml(teacher.code)}｜${escapeHtml(teacher.name)}</option>`).join("")
    : '<option value="">沒有符合的教師</option>';
  teacherSelect.value = state.currentTeacherCode;
  // 搜尋時直接展開成清單（最多顯示 8 位），不用再點開選單；沒搜尋就維持一般下拉選單。
  teacherSelect.size = search && teachers.length > 1 ? Math.min(teachers.length, 8) : 1;
  // 選單目前有幾位教師（搜尋時顯示符合幾位）。
  $("teacherMenuCount").textContent = search ? `（符合 ${teachers.length}／${allTeachers.length} 位）` : `（共 ${allTeachers.length} 位）`;
  const accessButton = $("unlockAllTeachersButton");
  if (accessButton) {
    accessButton.hidden = !SCHOOL_CONFIG.unlockPasswordDigest || !state.model.teachers.some((teacher) => MENU_TEACHER_CODES.has(teacher.code));
    accessButton.textContent = state.allTeachersUnlocked ? "已開放全部教師" : "開啟全部教師";
    accessButton.disabled = state.allTeachersUnlocked;
  }
  const periods = availablePeriods();
  $("startPeriod").innerHTML = periods.map((period) => `<option value="${period}">第 ${period} 節</option>`).join("");
  $("endPeriod").innerHTML = periods.map((period) => `<option value="${period}">第 ${period} 節</option>`).join("");
  if (!periods.includes(Number(state.startPeriod))) state.startPeriod = periods[0] ?? 1;
  if (!periods.includes(Number(state.endPeriod))) state.endPeriod = periods.at(-1) ?? 7;
  $("startPeriod").value = String(state.startPeriod);
  $("endPeriod").value = String(state.endPeriod);
  $("startDate").value = state.startDate;
  $("endDate").value = state.endDate;
}

function renderTeacherFilter() {
  const container = $("teacherFilter");
  const count = $("teacherFilterCount");
  const task = activeTask();
  if (!task) {
    if (count) count.textContent = "";
    container.innerHTML = '<span class="filter-empty">選擇課務後顯示符合前兩項篩選的教師。</span>';
    return;
  }
  const search = state.teacherFilterSearch.trim();
  const selectedAngle = activeMultiAngle(task);
  const eligible = new Set(candidatesIgnoringTeacherFilter()
    .filter((candidate) => modeEnabled(candidate.type))
    .filter((candidate) => candidate.type !== "多角調" || Number(candidate.angle) === selectedAngle)
    .map((candidate) => candidate.teacher.code));
  const candidatesByTeacher = new Map();
  candidatesIgnoringTeacherFilter().forEach((candidate) => {
    if (!candidatesByTeacher.has(candidate.teacher.code)) candidatesByTeacher.set(candidate.teacher.code, []);
    candidatesByTeacher.get(candidate.teacher.code).push(candidate);
  });
  if (count) count.textContent = `已選 ${[...eligible].filter((code) => state.teacherFilter.has(code)).length}/${eligible.size}`;
  const teacherPool = state.showSubstitute ? substituteTeacherCodes(task) : candidateTeacherCodes();
  let teachers = state.model.teachers.filter((teacher) => {
    const inPool = teacherPool.has(teacher.code);
    return inPool && (!search || matchesTeacherSearch(teacher, search));
  });
  if (state.showSubstitute) {
    const order = new Map(orderedSubstituteTeacherCodes(task).map((code, index) => [code, index]));
    teachers = teachers.sort((left, right) => (order.get(left.code) ?? Number.MAX_SAFE_INTEGER) - (order.get(right.code) ?? Number.MAX_SAFE_INTEGER));
  }
  if (!teachers.length) {
    container.innerHTML = '<span class="filter-empty">目前沒有符合處理方式與星期篩選的教師。</span>';
    return;
  }
  container.innerHTML = teachers.map((teacher) => {
    const teacherCandidates = candidatesByTeacher.get(teacher.code) ?? [];
    const noLegalDate = !state.showSubstitute && teacherCandidates.length > 0 && teacherCandidates.every((candidate) => planningDateOptions(candidate, task).length === 0);
    const disabled = !eligible.has(teacher.code) || noLegalDate;
    const disabledReason = noLegalDate
      ? "本學期沒有符合日期"
      : state.showSubstitute ? "目前沒有符合空堂或日期條件" : "目前沒有符合日期、節次或調課條件";
    return `
    <label class="teacher-chip ${disabled ? "disabled" : ""}" title="${disabled ? disabledReason : ""}">
      <input type="checkbox" data-teacher-filter="${escapeHtml(teacher.code)}" ${state.teacherFilter.has(teacher.code) && !disabled ? "checked" : ""} ${disabled ? "disabled" : ""}>
      ${escapeHtml(teacher.name)}${disabled ? `（${escapeHtml(disabledReason)}）` : ""}
    </label>
  `;
  }).join("");
}

function renderSubstitutePoolControls() {
  const modes = $("filterModes");
  if (!modes) return;
  let controls = $("substitutePoolControls");
  if (!controls) {
    modes.insertAdjacentHTML("afterend", '<div id="substitutePoolControls" class="substitute-pool-controls"><span>代課教師池</span><label><input type="radio" name="substitutePool" value="class" checked>該班級授課教師</label><label><input type="radio" name="substitutePool" value="subject">同科目／同領域教師</label><input id="substituteTeacherSearch" class="substitute-teacher-search" type="search" aria-label="搜尋全體教師" placeholder="搜尋全體教師（姓名或代碼）" autocomplete="off"><span id="substitutePoolNote" class="field-hint"></span></div>');
    controls = $("substitutePoolControls");
    controls.addEventListener("input", (event) => {
      if (!event.target.matches("#substituteTeacherSearch")) return;
      setTeacherSearch(event.target.value);
    });
    controls.addEventListener("change", (event) => {
      if (event.target.matches("[name=homeroomTeacher]")) {
        const task = activeTask();
        if (task) state.homeroomSelections[task.lesson.classCode] = event.target.value;
        state.candidateSearchCache.clear();
        saveDraft();
        renderAll();
        return;
      }
      if (!event.target.matches("[name=substitutePool]")) return;
      state.substitutePoolSource = event.target.value;
      state.candidateSearchCache.clear();
      state.selectedCandidateKeys.clear();
    state.teacherFilter = substituteTeacherCodes(activeTask());
      renderAll();
    });
  }
  controls.hidden = !state.showSubstitute;
  const searchBox = $("substituteTeacherSearch");
  if (searchBox && searchBox.value !== state.teacherFilterSearch) searchBox.value = state.teacherFilterSearch;
  const groupSearch = $("teacherFilterSearch");
  if (groupSearch && groupSearch.value !== state.teacherFilterSearch) groupSearch.value = state.teacherFilterSearch;
  controls.querySelectorAll("[name=substitutePool]").forEach((input) => { input.checked = input.value === state.substitutePoolSource; });
  const task = activeTask();
  const count = orderedSubstituteTeacherCodes(task).length;
  const note = $("substitutePoolNote");
  const existingHomeroom = $("homeroomTeacherChoice");
  if (existingHomeroom) existingHomeroom.remove();
  const homeroom = homeroomTeacherCodes(task);
  if (state.showSubstitute && state.substitutePoolSource === "class" && homeroom.length > 1) {
    controls.insertAdjacentHTML("beforeend", `<label id="homeroomTeacherChoice">班導師<select name="homeroomTeacher"><option value="">班會教師都優先</option>${homeroom.map((code) => `<option value="${escapeHtml(code)}">${escapeHtml(getTeacherName(code))}</option>`).join("")}</select></label>`);
    $("homeroomTeacherChoice").querySelector("select").value = state.homeroomSelections[task.lesson.classCode] ?? "";
  }
  if (note) note.textContent = task
    ? `目前 ${count} 位${state.substitutePoolSource === "class" ? "，班導師優先" : ""}；輸入姓名可搜尋全體教師`
    : "選擇課務後顯示教師池";
}

function activeTask() {
  return getTask(state.activeTaskId);
}

function modeEnabled(type) {
  if (type === "調課") return state.showSwap;
  if (type === "互代") return state.showMutual;
  if (type === "代課") return state.showSubstitute;
  if (type === "多角調") return state.showMulti;
  return false;
}

function isSchoolAssignment(candidate) {
  return Boolean(candidate?.schoolAssignment);
}

function candidatesIgnoringTeacherFilter() {
  const task = activeTask();
  if (!task) return [];
  const reserved = reservedSlots(task.id);
  const angle = state.showMulti ? activeMultiAngle(task) : null;
  const reservationKey = state.proposals.map((proposal) => `${proposal.id}:${proposal.status}:${proposal.finalCandidateIndex ?? ""}:${(proposal.assignments ?? []).length}`).join(";");
  const key = [task.id, angle ?? "", state.currentTeacherCode, state.startDate, state.endDate, [...candidateExchangeDays(task)].sort().join(","), state.showSwap, state.showSubstitute, state.showMutual, state.showMulti, state.substitutePoolSource, state.teacherFilterSearch.trim(), reservationKey].join("|");
  if (state.candidateSearchCache.has(key)) return state.candidateSearchCache.get(key);
  const precomputedMultiPlans = state.showMulti && angle
    ? { byAngle: multiBuckets(task, angle) }
    : null;
  const result = findCandidates(state.model, {
    currentTeacherCode: state.currentTeacherCode,
    target: { ...task.lesson, date: task.lesson.date || task.date },
    start: state.startDate,
    end: state.endDate,
    teacherFilter: state.showSubstitute ? substituteTeacherCodes(task) : candidateTeacherCodes(),
    exchangeDays: candidateExchangeDays(task),
    reserved,
    advanced: state.showMulti,
    multiAngle: angle,
    precomputedMultiPlans,
    maxTeachers: 5,
    maxDepth: 4,
  });
  if (state.showSubstitute && !reservedSlotKey(state.model, reserved, { ...task.lesson, date: task.date })) {
    result.unshift({
      type: "代課",
      schoolAssignment: true,
      teacher: { code: "__school_assignment__", name: "學校排代" },
      target: { ...task.lesson, date: task.date },
      reciprocal: null,
      chain: [],
      label: "由學校課務組安排代課教師",
    });
  }
  if (state.showSubstitute) {
    const priority = new Map(orderedSubstituteTeacherCodes(task).map((code, index) => [code, index]));
    result.sort((left, right) => {
      const leftPriority = left.schoolAssignment ? -1 : priority.get(left.teacher.code) ?? Number.MAX_SAFE_INTEGER;
      const rightPriority = right.schoolAssignment ? -1 : priority.get(right.teacher.code) ?? Number.MAX_SAFE_INTEGER;
      return leftPriority - rightPriority;
    });
  }
  state.candidateSearchCache.set(key, result);
  return result;
}

function multiSearchOptions(task, angle) {
  return {
    currentTeacherCode: state.currentTeacherCode,
    target: { ...task.lesson, date: task.lesson.date || task.date },
    start: state.startDate,
    end: state.endDate,
    teacherFilter: candidateTeacherCodes(),
    exchangeDays: candidateExchangeDays(task),
    reserved: reservedSlots(task.id),
    maxTeachers: 5,
    maxDepth: 4,
    angles: [angle],
    materializePlans: false,
  };
}

function multiBuckets(task = activeTask(), angle = 3) {
  if (!task || typeof enumerateMultiChains !== "function") return {};
  const reservationKey = state.proposals.map((proposal) => `${proposal.id}:${proposal.status}:${proposal.finalCandidateIndex ?? ""}:${(proposal.assignments ?? []).length}`).join(";");
  const key = [task.id, angle, state.currentTeacherCode, state.startDate, state.endDate, [...candidateExchangeDays(task)].sort().join(","), reservationKey].join("|");
  if (state.multiSearchCache.has(key)) return state.multiSearchCache.get(key);
  try {
    const result = enumerateMultiChains(state.model, multiSearchOptions(task, angle)) ?? {};
    state.multiSearchCache.set(key, result);
    return result;
  } catch (error) {
    console.warn("多角調搜尋失敗", error);
    state.multiSearchCache.set(key, {});
    return {};
  }
}

function normalizeMultiBucket(bucket) {
  const firstAdjustments = Array.isArray(bucket?.firstAdjustments) ? bucket.firstAdjustments : Array.isArray(bucket?.first) ? bucket.first : [];
  const plans = Array.isArray(bucket?.plans) ? bucket.plans : Array.isArray(bucket?.combinations) ? bucket.combinations : [];
  return {
    firstAdjustments,
    plans,
    totalCount: Number.isFinite(Number(bucket?.totalCount)) ? Number(bucket.totalCount) : plans.length,
  };
}

function activeMultiAngle(task = activeTask()) {
  if (!state.showMulti) return 3;
  if (state.multiAngleFilter === "min") {
    for (const angle of [3, 4, 5]) {
      if (normalizeMultiBucket(multiBuckets(task, angle)[angle]).totalCount > 0) return angle;
    }
    return 3;
  }
  const selected = Number(state.multiAngleFilter);
  return [3, 4, 5].includes(selected) ? selected : 3;
}

function cappedCount(value) {
  const count = Number(value) || 0;
  return count > 10 ? "10+" : String(count);
}

function renderMultiSummary() {
  const group = $("multiAngleFilterGroup");
  const select = $("multiAngleFilter");
  const summary = $("multiSummary");
  if (!group || !select || !summary) return;
  group.hidden = !state.showMulti;
  select.value = state.multiAngleFilter;
  if (!state.showMulti || !activeTask()) {
    summary.innerHTML = state.showMulti ? "請先點選要處理的課務。" : "";
    return;
  }
  const angle = activeMultiAngle();
  const bucket = normalizeMultiBucket(multiBuckets(activeTask(), angle)[angle]);
  summary.innerHTML = `<span class="summary-count"><strong>${angle} 角調</strong></span><span class="summary-count">合法第一次調課 <strong>${cappedCount(bucket.firstAdjustments.length)}</strong></span><span class="summary-count">完整合法組合 <strong>${cappedCount(bucket.totalCount)}</strong></span>`;
}

function visibleCandidates() {
  const task = activeTask();
  if (!task) return [];
  const angle = activeMultiAngle(task);
  const search = state.teacherFilterSearch.trim();
  return candidatesIgnoringTeacherFilter().filter((candidate) => {
    // 搜尋姓名時只列符合的老師（學校排代照留；多角調是整串鏈，不套用）。
    if (search && !isSchoolAssignment(candidate) && candidate.type !== "多角調" && !matchesTeacherSearch(candidate.teacher, search)) return false;
    if (!modeEnabled(candidate.type) || (!isSchoolAssignment(candidate) && !state.teacherFilter.has(candidate.teacher.code))) return false;
    if (candidate.type === "多角調" && Number(candidate.angle) !== angle) return false;
    return true;
  });
}

function multiPathFor(candidate) {
  const key = multiRootKey(candidate);
  return [...(state.multiPathSelections.get(key) ?? candidate.multiPath ?? [])];
}

// ponytail: 最後一層的複選放在同一個 Map 的「根鍵#final」底下，所有清除路徑的地方就一起清掉，不必另外記得清。
function multiFinalPicks(candidate) {
  return [...(state.multiPathSelections.get(`${multiRootKey(candidate)}#final`) ?? [])];
}

function setMultiPath(candidate, path) {
  state.multiPathSelections.set(multiRootKey(candidate), path);
  state.multiPathSelections.set(`${multiRootKey(candidate)}#final`, []);
}

function isMultiProposal(proposal) {
  return proposalCandidates(proposal)[0]?.type === "多角調";
}

// 紅色多角調正在建鏈：選了第一層老師後，週課表換成「需要釋放空堂」那位老師的課表，一層一層往下選。
function multiBuild() {
  const task = activeTask();
  if (!task || !state.showMulti || getTaskProposal(task.id)) return null;
  const root = visibleCandidates().find((candidate) => candidate.type === "多角調" && state.selectedCandidateKeys.has(candidateKey(candidate)));
  if (!root?.firstAdjustment?.tree) return null;
  const { tree, nodes } = multiTreeAtPath(root);
  if (!tree?.blockedLesson?.teacherCode) return null;
  const required = Number(root.angle) - 2; // 第 1 層之後要再找的老師數
  // 這位老師在原節次要改上的課：第 2 層是我的課務，更深的層是上一位被釋放老師原本那堂。
  const previousTree = nodes.length ? (nodes.length === 1 ? root.firstAdjustment.tree : nodes.at(-2).children) : null;
  const incoming = previousTree?.blockedLesson ?? task.lesson;
  // 上一層已談定、這位老師要換出去的課。
  const settled = nodes.at(-1)?.lesson ?? root.firstAdjustment.reciprocal;
  return { task, root, tree, nodes, incoming, settled, layer: nodes.length + 2, total: required + 1, last: nodes.length === required - 1, picks: multiFinalPicks(root) };
}

// 黃色多角調「給老師看」的畫面：週課表換成正在問的那位老師，只標他要答應的調課。其他課務、其他層都不畫。
function chainAskModel() {
  const task = activeTask();
  if (!task || state.chainAskTaskId !== task.id) return null;
  const proposal = getTaskProposal(task.id);
  if (proposal?.status !== "confirming" || !isMultiProposal(proposal)) return null;
  const progress = chainProgressOf(proposal);
  if (!progress.current) return null;
  const pick = proposalCandidates(proposal)[progress.pickIndex];
  const leg = multiChainLayers(pick)[progress.current - 1];
  // 倒數第二位：每個最後一層選項都是他可以換的「1」。
  const next = progress.lastLayer ? [] : [...new Map(proposalCandidates(proposal).map((candidate) => multiChainLayers(candidate)[progress.current]).filter(Boolean).map((item) => [legSignature(item), item])).values()];
  return { task, leg, next, last: progress.lastLayer, teacherCode: leg.toTeacherCode };
}

// 這一格在被問老師的課表上要怎麼寫；不相關的格子回傳空字串，照一般課表畫。
function chainAskCellHtml(ask, day, period, lesson) {
  const at = (item) => item?.day === day && item?.period === period;
  const block = (mark, label, item) => `<div class="chain-ask-part" data-chain-ask="${mark}"><span class="chain-free-label">${escapeHtml(label)}</span>${renderCellLines(item)}</div>`;
  const parts = [];
  if (at(ask.leg.fromLesson)) {
    parts.push(`<strong class="related-date">${escapeHtml(officeDateText(ask.task.date))}</strong>`);
    if (ask.next[0]?.fromLesson) parts.push(block("start", "原本這節（換出去 1）", ask.next[0].fromLesson));
    parts.push(block("start", ask.last ? "改上" : "改上（2）", ask.leg.fromLesson));
  }
  if (at(ask.leg.toLesson)) parts.push(block("2", ask.last ? "換出去" : "換出去（2）", lesson ?? ask.leg.toLesson));
  ask.next.filter((item) => at(item.toLesson)).forEach((item) => parts.push(block("1", "改上（1）", item.toLesson)));
  return parts.join("");
}

function chainLayerTag(text) {
  return `<span class="chain-layer-tag">${escapeHtml(text)}</span>`;
}

function lessonBrief(lesson) {
  return lesson ? `${DAY_LABELS[lesson.day] ?? ""}${lesson.period ?? ""} ${lessonDisplay(lesson).slice(0, 2).join(" ")}` : "";
}

// 建鏈時，被釋放老師週課表上的選項：每個選項是下一層老師可以拿來互調的那堂課。
function multiBuildOptionsHtml(build, day, period) {
  const options = (build.tree.children ?? []).filter((child) => child.lesson.day === day && child.lesson.period === period);
  if (!options.length) return "";
  return `<div class="cell-options">${options.map((child) => {
    const picked = build.picks.includes(child.key);
    const note = build.last ? (picked ? "已選" : "") : `往下 ${cappedCount(child.directChildCount)} 個選項`;
    return `<button type="button" class="board-option chain-item multi-build-option${picked ? " selected" : ""}" ${build.last ? `data-multi-final="${escapeHtml(child.key)}" aria-pressed="${picked}"` : `data-multi-node="${escapeHtml(child.key)}"`}><span class="chain-lines">${renderCellLines(child.lesson)}</span>${note ? `<small>${note}</small>` : ""}</button>`;
  }).join("")}</div>`;
}

// 這個方案的詢問進度，帶入畫面上正點選的那一位老師。
function chainProgressOf(proposal) {
  return multiChainProgress(proposal, state.chainFocus?.taskId === proposal?.targetTaskId ? state.chainFocus?.key : "");
}

// 黃色／已確認多角調：整條調課鏈畫在自己的週課表上。共用的前幾層只畫一格，最後一層每個選項各一格。
function multiChainItems(proposal) {
  const progress = chainProgressOf(proposal);
  const items = new Map();
  displayProposalCandidates(proposal).forEach((candidate) => multiChainLayers(candidate).forEach((leg, index) => {
    const signature = `${index}|${legSignature(leg)}`;
    if (!items.has(signature)) items.set(signature, { layer: index + 1, leg, candidateKeys: [] });
    items.get(signature).candidateKeys.push(candidateKey(candidate));
  }));
  return { progress, items: [...items.values()] };
}

function multiChainItemsHtml(proposal, chain, day, period) {
  const here = chain.items.filter(({ leg }) => leg.toLesson?.day === day && leg.toLesson?.period === period);
  if (!here.length) return "";
  const { progress } = chain;
  const confirming = proposal.status === "confirming";
  return `<div class="cell-options">${here.map(({ layer, leg, candidateKeys }) => {
    const key = legSignature(leg);
    const done = progress.agreed.has(key);
    // 問第 k 位老師時同時問兩堂：第 k+1 層（① 先把原節次空出來）與第 k 層（② 空出來後改上前一位的課）。
    const mark = !progress.current ? "" : key === progress.focusKey ? (progress.lastLayer ? "詢問中" : "②") : layer === progress.current + 1 ? "①" : "";
    const stateClass = mark ? "chain-current" : done ? "chain-done" : progress.current ? "chain-todo" : "chain-open";
    // 問倒數第二位時，最後一層的格子是「勾出他願意換的」（可複選）；其他時候點格子＝問這位老師，已同意的則是設定日期。
    const choosable = confirming && progress.penultimate && layer === progress.total && proposalCandidates(proposal).length > 1;
    const picked = choosable && candidateKeys.some((item) => state.selectedCandidateKeys.has(item));
    const dates = confirming ? chainLegDates(proposal, key) : [leg.toDate || leg.adjustmentDate].filter(Boolean);
    const dateText = dates.length > 2 ? `${officeDateText(dates[0])} 等 ${dates.length} 天` : dates.map(officeDateText).join("、");
    const foot = [dateText, choosable ? (picked ? "✓ 願意換" : "點選＝願意換") : ""].filter(Boolean).join(" · ");
    const tagName = confirming ? "button" : "div";
    const action = choosable ? `type="button" data-chain-pick="${escapeHtml(candidateKeys[0])}" aria-pressed="${picked}"`
      : confirming ? `type="button" data-chain-cell="${escapeHtml(key)}"` : "";
    return `<${tagName} ${action} class="board-option chain-item ${stateClass}${picked ? " selected" : ""}" data-chain-leg="${escapeHtml(key)}" data-chain-layer="${layer}">${chainLayerTag(`第${layer}層${done && confirming ? " ✓" : ""}`)}${mark ? `<span class="chain-ask-mark">${mark}</span>` : ""}<span class="chain-lines">${renderCellLines(leg.toLesson)}</span>${foot ? `<small>${escapeHtml(foot)}</small>` : ""}</${tagName}>`;
  }).join("")}</div>`;
}

// 鏈上每一堂調課（各方案共用的只列一次）：第幾層、在哪個方案、對應的日期段落。
function chainLegs(proposal, candidates = proposalCandidates(proposal)) {
  const task = taskFromProposal(proposal);
  const legs = new Map();
  for (const candidate of candidates) for (const segment of candidatePlanningSegments(candidate, task)) {
    const key = legSignature(segment.leg);
    if (!legs.has(key)) legs.set(key, { key, layer: segment.layer, leg: segment.leg, candidate, segment, task });
  }
  return [...legs.values()].sort((a, b) => a.layer - b.layer);
}

// 這堂調課目前可行的日期：可以是空的（等另一位老師）、也可以有好幾天；確認前要縮到唯一一天。
function chainLegDates(proposal, key) {
  const item = chainLegs(proposal).find((entry) => entry.key === key);
  return item ? [...ensureCandidatePlanSegment(item.candidate, item.task, item.segment)].sort() : [];
}

// 這堂調課的兩位老師（除了我）有一位同意了，就可以先設定日期。
function chainLegDatable(proposal, progress, key) {
  return progress.agreed.has(key) || proposalCandidates(proposal).some((candidate) => {
    const route = multiChainLayers(candidate).map(legSignature);
    return progress.agreed.has(route[route.indexOf(key) - 1]);
  });
}

// 寫進每一個共用這堂調課的方案。
function setChainLegDates(proposal, key, dates) {
  const task = taskFromProposal(proposal);
  for (const candidate of proposalCandidates(proposal)) {
    const saved = candidatePlanningSegments(candidate, task).map((segment) => {
      if (legSignature(segment.leg) === key) state.candidatePlanDates.set(segment.key, new Set(dates));
      return { index: segment.index, label: segment.label, dates: [...ensureCandidatePlanSegment(candidate, task, segment)] };
    });
    candidate.plannedSegmentDates = saved;
    candidate.plannedDates = saved.flatMap((segment) => segment.dates);
  }
  proposal.assignments = proposalCandidates(proposal).flatMap((candidate) => proposalAssignments(candidate, task));
}

// 精簡調課鏈：我 → 第1層 → 第2層…，每格標 ✓ 已同意、● 進行中、✕ 斷在這裡、○ 還沒問。chip.focus＝可以點選這位老師；chip.alt＝同一層的另一個選項。
function chainStripHtml(chips) {
  const marks = { done: "✓", current: "●", failed: "✕", todo: "○" };
  return `<ol class="chain-strip">${chips.map((chip) => {
    const inner = `${chip.layer ? `<b>${chip.layer}</b>` : ""}${escapeHtml(chip.name)}${chip.state ? `<i aria-hidden="true">${marks[chip.state]}</i>` : ""}`;
    const label = chip.state ? ` aria-label="${chip.layer ? `第 ${chip.layer} 層 ` : ""}${escapeHtml(chip.name)}：${{ done: "已同意", current: "進行中", failed: "失敗", todo: "尚未詢問" }[chip.state]}"` : "";
    return `<li class="chain-chip ${chip.state ?? ""}${chip.here ? " here" : ""}${chip.alt ? " alt" : ""}"${label}>${chip.focus ? `<button type="button" data-chain-focus="${escapeHtml(chip.focus)}" aria-pressed="${Boolean(chip.here)}">${inner}</button>` : chip.back != null ? `<button type="button" data-multi-back="${chip.back}">${inner}</button>` : inner}</li>`;
  }).join("")}</ol>`;
}

function proposalChainChips(proposal, interactive = false) {
  const progress = chainProgressOf(proposal);
  const legs = chainLegs(proposal, displayProposalCandidates(proposal));
  return [{ name: "我" }, ...legs.map(({ key, layer, leg }) => {
    const siblings = legs.filter((item) => item.layer === layer);
    // 同一層有多個選項時加上節次，同一位老師的不同堂課才分得出來。
    const name = `${leg.toTeacherName ?? ""}${siblings.length > 1 ? ` ${DAY_LABELS[leg.toLesson?.day] ?? ""}${leg.toLesson?.period ?? ""}` : ""}`;
    const chipState = progress.agreed.has(key) ? "done"
      : progress.failedLayer === layer && ["failed", "reverted"].includes(proposal.status) ? "failed"
      : progress.current && key === progress.focusKey ? "current" : "todo";
    return { layer, name, state: chipState, alt: siblings[0].key !== key, here: interactive && key === progress.focusKey, focus: interactive ? key : "" };
  })];
}

// 可以設定日期的每一堂調課：日期可多選、可留空；有兩天以上時點其中一天就定案。
function chainDateRowsHtml(proposal, progress) {
  const pick = progress.allAgreed && !progress.current ? proposalCandidates(proposal)[progress.pickIndex] : null;
  const rows = chainLegs(proposal, pick ? [pick] : undefined).filter(({ key }) => chainLegDatable(proposal, progress, key)).map(({ key, layer, leg, segment, task }) => {
    const dates = chainLegDates(proposal, key);
    // 設定之後才被別的課務占用的日期：只標示，不能點，也不算定案。
    const options = new Set(segmentDateOptions(segment, task));
    const text = (date) => `${officeDateText(date)}(${dateToDay(date)})`;
    const chosen = dates.length > 1
      ? `${dates.map((date) => !options.has(date) ? `<small>${escapeHtml(text(date))} 已不可用</small>` : `<button type="button" class="chain-date" data-chain-date-only="${escapeHtml(key)}" data-date="${escapeHtml(date)}" aria-label="第 ${layer} 層只留 ${escapeHtml(text(date))}">${escapeHtml(text(date))}</button>`).join("")}<small>${dates.some((date) => options.has(date)) ? "點一天就定案" : "請改日期"}</small>`
      : dates.length && !options.has(dates[0]) ? `<small>${escapeHtml(text(dates[0]))} 已不可用，請改日期</small>`
      : dates.length ? `<strong>${escapeHtml(text(dates[0]))} ✓</strong>` : "<small>日期未定</small>";
    return `<li><span class="chain-date-name"><b>${layer}</b>${escapeHtml(leg.toTeacherName ?? "")}｜${escapeHtml(lessonBrief(leg.toLesson))}</span>${chosen}<button type="button" class="button button-secondary" data-chain-date="${escapeHtml(key)}">${dates.length ? "改日期" : "設定日期"}</button></li>`;
  });
  return rows.length ? `<ul class="chain-dates" aria-label="各堂調課日期">${rows.join("")}</ul>` : "";
}

// 週課表上方的調課鏈列：建鏈時可以點前面的老師退回那一層；確認時寫出這一層要問誰、問什麼。
function renderChainBar() {
  const bar = $("multiChainBar");
  if (!bar) return;
  // 重畫（設定日期、切到給老師看的畫面）前先記住已輸入的失敗原因，問同一位時放回去。
  const reasonInput = bar.querySelector("[data-chain-fail-reason]");
  if (reasonInput) bar.dataset.failText = reasonInput.value;
  const task = activeTask();
  const build = multiBuild();
  const proposal = task ? getTaskProposal(task.id) : null;
  const askView = chainAskModel();
  if (askView) {
    bar.innerHTML = `<div class="chain-ask-bar"><p class="chain-hint">這是給 ${escapeHtml(askView.leg.toTeacherName ?? "")} 看的畫面，可以用「下載圖片」傳給他。</p><button type="button" class="button button-secondary" data-chain-ask-exit>回確認畫面</button></div>`;
    bar.hidden = false;
    return;
  }
  // 沒有任何候選時要寫出原因，不要讓人以為壞了。
  if (task && !proposal && !build && state.model && !visibleCandidates().length) {
    const irregular = isIrregularClassCode(task.lesson.classCode);
    const substitute = document.querySelector('[data-mode="substitute"]')?.checked;
    bar.innerHTML = `<p class="chain-hint"><strong>${irregular && !substitute ? "這堂是跨班分組課（社團、資源班等），不能調課，請改用「代課」。" : "目前的處理方式沒有可行的方案，請換一種處理方式或放寬條件。"}</strong></p>`;
    bar.hidden = false;
    return;
  }
  if (build) {
    const blocked = build.tree.blockedLesson;
    const chips = [
      { name: "我", back: -1 },
      // 建鏈時還沒詢問任何人，已選的老師不標 ✓（✓ 只代表「已同意」）。
      { layer: 1, name: build.root.teacher.name, back: 0 },
      ...build.nodes.map((node, index) => ({ layer: index + 2, name: node.teacherName, back: index + 1 })),
      { layer: build.layer, name: build.picks.length ? [...new Set(build.picks.map((key) => build.tree.children.find((child) => child.key === key)?.teacherName ?? ""))].join("／") : "？", state: "current", here: true },
    ];
    chips.at(-2).back = null; // 目前所在那位老師不用再點
    const touch = !canHoverPreview() ? "手機上點一下先看箭頭，再點一次才選定。" : "";
    bar.innerHTML = `${chainStripHtml(chips)}<p class="chain-hint"><strong>第 ${build.layer} 層：幫 ${escapeHtml(getTeacherName(blocked.teacherCode))} 空出${escapeHtml(DAY_LABELS[blocked.day] ?? "")}第 ${escapeHtml(blocked.period)} 節。</strong>${build.last ? `點選候選課（可複選），那位老師接手「${escapeHtml(lessonBrief(blocked))}」；選好按「確定」。` : `點一堂候選課，那位老師就接手「${escapeHtml(lessonBrief(blocked))}」。`}${touch}點上面的名字可以退回，點「我」取消這條鏈。</p>`;
    bar.hidden = false;
    return;
  }
  if (!proposal || !isMultiProposal(proposal) || !["confirming", "confirmed"].includes(proposal.status)) {
    bar.hidden = true;
    bar.innerHTML = "";
    return;
  }
  const progress = chainProgressOf(proposal);
  const candidates = proposalCandidates(proposal);
  const pick = candidates[progress.pickIndex];
  const focused = chainLegs(proposal).find(({ key }) => key === progress.focusKey);
  const focusName = escapeHtml(focused?.leg.toTeacherName ?? "");
  const confirming = proposal.status === "confirming";
  let hint;
  if (proposal.status === "confirmed") hint = `整條調課鏈已確認。全局視角會用同一個顏色標出 #${taskDisplayNumber(task.id)}-1、#${taskDisplayNumber(task.id)}-2…。`;
  else if (progress.current) {
    const choose = progress.penultimate && candidates.length > 1;
    hint = `現在詢問 ${focusName}${progress.lastLayer ? "，同意就按" : "：課表上 1、2 兩堂都同意才按"}「確認 ${focusName} 同意」${choose ? "；先點選他願意換的 1（可複選）" : ""}。`;
  } else if (!progress.allAgreed) hint = "先問哪一位都可以：點上面的名字，或點課表上的格子。";
  else if (!pick) hint = `有 ${progress.complete.length} 個最後一層選項都全員同意：點上面的名字選一個採用。`;
  else hint = planDatesComplete(pick, task) ? "全部同意，日期也都定了，按「確認」完成。" : "全部老師都同意了。每一堂都選定唯一一天，才能按「確認」。";
  const failControls = progress.current
    ? `<div class="chain-fail"><input class="report-school-input" data-chain-fail-reason type="text" maxlength="80" placeholder="失敗原因（例如：對方不同意）" aria-label="失敗原因"><button type="button" class="button button-secondary" data-chain-fail>記錄失敗</button><button type="button" class="button button-secondary" data-chain-ask-open>給老師看的畫面</button><small>${progress.failureDropsOption ? "只刪掉這個最後一層選項，其他選項保留。" : "整條調課鏈退回紅色，紀錄保留。"}</small></div>`
    : "";
  const undoButton = confirming && focused && !progress.current
    ? `<div class="chain-fail"><button type="button" class="button button-secondary" data-chain-undo>取消 ${focusName} 的同意</button><small>回到還沒詢問這位老師的狀態。</small></div>` : "";
  const askKey = `${proposal.id}|${progress.current ? progress.focusKey : ""}`;
  if (bar.dataset.askKey !== askKey) bar.dataset.failText = "";
  bar.dataset.askKey = askKey;
  bar.innerHTML = `${chainStripHtml(proposalChainChips(proposal, confirming))}<p class="chain-hint">${hint}</p>${failControls}${undoButton}${confirming ? chainDateRowsHtml(proposal, progress) : ""}`;
  if (failControls) bar.querySelector("[data-chain-fail-reason]").value = bar.dataset.failText;
  bar.hidden = false;
}

function multiTreeAtPath(candidate) {
  let tree = candidate.firstAdjustment?.tree ?? null;
  const nodes = [];
  for (const pathKey of multiPathFor(candidate)) {
    const child = tree?.children?.find((item) => item.key === pathKey);
    if (!child) return { tree: null, nodes };
    nodes.push(child);
    tree = child.children;
  }
  return { tree, nodes };
}

function resolvedCandidate(candidate, path = multiPathFor(candidate)) {
  if (candidate.type !== "多角調" || candidate.legs?.length || candidate.multiComplete) return candidate;
  const plan = materializeMultiPlan(candidate.firstAdjustment, path);
  if (!plan) return { ...candidate, multiPath: path, multiComplete: false };
  return {
    ...candidate,
    ...plan,
    firstAdjustment: candidate.firstAdjustment,
    multiRootKey: multiRootKey(candidate),
    multiPath: path,
    multiComplete: true,
    directChildCount: candidate.directChildCount,
    descendantCount: candidate.descendantCount,
    totalDescendantCount: candidate.totalDescendantCount,
  };
}

// 多角調：最後一層複選幾位，就存成幾個完整方案（前幾層相同，只差最後一層）。
function multiFinalPlans(candidate) {
  const path = multiPathFor(candidate);
  return multiFinalPicks(candidate).map((key) => resolvedCandidate(candidate, [...path, key])).filter((plan) => plan.multiComplete);
}

function selectedVisibleCandidates() {
  return visibleCandidates()
    .filter((candidate) => state.selectedCandidateKeys.has(candidateKey(candidate)))
    .flatMap((candidate) => candidate.type === "多角調" ? multiFinalPlans(candidate) : [candidate]);
}

function hasIncompleteMultiSelection() {
  return visibleCandidates()
    .filter((candidate) => state.selectedCandidateKeys.has(candidateKey(candidate)))
    .some((candidate) => candidate.type === "多角調" && !multiFinalPlans(candidate).length);
}

function candidateBoardSlot(candidate, task) {
  if (candidate.type === "代課" || !candidate.reciprocal) return slotKey(task.lesson.day, task.lesson.period);
  return slotKey(candidate.reciprocal.day, candidate.reciprocal.period);
}

function tasksAtSlot(day, period, date = "") {
  return state.tasks.filter((task) => task.lesson.day === day && task.lesson.period === period && (!date || task.date === date));
}

function planningDateOptionsForLesson(lesson, task, teacherCodes = [state.currentTeacherCode], receiverCodes = []) {
  if (!lesson || !task.date) return [task.date].filter(Boolean);
  // 排除相關老師（預設是目前教師）與該班在其他課務已承諾的同日同節（本課務自己的保留不算）。
  const reserved = reservedSlots(task.id);
  // 接手的老師那一天自己也要沒課：搜尋方案時看的是原課務那一週，換到單雙週不同的日期要重新查原課表。
  const open = (date) => !teacherCodes.some((teacherCode) => reservedSlotKey(state.model, reserved, { ...lesson, teacherCode, date }))
    && !receiverCodes.some((code) => lessonsAt(state.model, code, dateToDay(date), lesson.period, date).length);
  // 指定日期的課（例如週六補課）只能在那一天上。
  if (lesson.date) return [lesson.date].filter(open);
  const day = lesson.day;
  const anchor = state.startDate || task.date;
  const termStart = state.model?.weekCalendar?.anchorDate || addDays(anchor, -120);
  const datedLessons = [...new Set((state.model?.lessons ?? []).map((lesson) => lesson.date).filter(Boolean))].sort();
  const termEnd = datedLessons.at(-1) || addDays(termStart, 180);
  const rawWeekType = String(lesson.weekType ?? "").trim().toLowerCase();
  // 只依「這堂課自己的」單雙週限制日期；每週都有的課不可再套用原課務的單雙週。
  const lessonWeekType = ["odd", "1", "單", "單週"].includes(rawWeekType) ? "odd" : ["even", "2", "雙", "雙週"].includes(rawWeekType) ? "even" : "";
  return dateRange(termStart, termEnd, 400)
    .filter((date) => dateToDay(date) === day)
    .filter((date) => !lessonWeekType || weekInfoForDate(state.model, date)?.weekType === lessonWeekType)
    .filter((date) => isEighthPeriodOpen(state.model, date, lesson.period))
    .filter(open);
}

// 多角調一層牽涉的所有老師（協同授課含兩堂課的整組）；可選日期與占用紀錄共用，兩邊才會一致。
function legTeacherCodes(leg) {
  const group = leg.coTeaching?.requiresAllTeachers ? [...(leg.coTeaching.targetTeacherCodes ?? []), ...(leg.coTeaching.reciprocalTeacherCodes ?? [])] : [];
  return [...new Set([leg.fromTeacherCode, leg.toTeacherCode, ...group])];
}

// 發起人＝原課務的老師；不看畫面上的教師，重新載入時可能已換成別人。
function initiatorCodeOf(task) {
  return task?.lesson?.teacherCode || state.currentTeacherCode;
}

// 調課／互代換過來那堂牽涉的老師：我、原授課者，協同授課含整組。原授課者也要算，同一堂課才不會再被別的方案換出一次。
function swapTeacherCodes(candidate, task) {
  return legTeacherCodes({ fromTeacherCode: initiatorCodeOf(task), toTeacherCode: candidate.teacher?.code, coTeaching: candidate.coTeaching });
}

// 換過來那堂由誰去上：協同授課整堂調課時是原課務整組，其餘是一個人。
function receiverCodesOf(coTeaching, teacherCode) {
  return coTeaching?.requiresAllTeachers && coTeaching.targetTeacherCodes?.length ? coTeaching.targetTeacherCodes : [teacherCode];
}

function segmentDateOptions(segment, task) {
  if (segment?.fixedDate) return [segment.fixedDate];
  // 要和確認時的衝堂檢查看同一組老師（多角調第 2 層以後是前一位老師和對方，不是我）。
  return planningDateOptionsForLesson(segment?.lesson, task, segment?.teachers, segment?.receivers);
}

function candidatePlanningSegments(candidate, task) {
  if (!candidate || candidate.type === "代課") return [];
  // 鍵要含課務：同一門課在不同週的方案內容相同，只用方案當鍵會互相覆寫日期。
  const keyBase = `${task?.id ?? ""}|${candidateKey(candidate)}`;
  if (candidate.type === "多角調") {
    // 建鏈中的第一層還沒成為完整方案，不選日期（日期等整條鏈都同意後才選）。
    if (!Array.isArray(candidate.legs) || !candidate.legs.length) return [];
    // 依層序（第 1 層先）選日期；index 仍對應 legs，存檔格式不變。
    const layerOf = (leg) => multiChainLayers(candidate).findIndex((item) => legSignature(item) === legSignature(leg)) + 1;
    return candidate.legs.map((leg, index) => ({
      index,
      layer: layerOf(leg),
      key: `${keyBase}::leg:${index}`,
      label: `第 ${layerOf(leg)} 層：${leg.fromTeacherName ?? leg.fromTeacherCode ?? ""} ↔ ${leg.toTeacherName ?? leg.toTeacherCode ?? ""}`,
      lesson: leg.toLesson ?? leg.fromLesson,
      leg,
      teachers: legTeacherCodes(leg),
      receivers: receiverCodesOf(leg.coTeaching, leg.fromTeacherCode),
    })).sort((a, b) => a.layer - b.layer);
  }
  if (candidate.type === "互代") {
    return [
      { index: 0, key: `${keyBase}::mutual:reciprocal`, label: "對方回補課", lesson: candidate.reciprocal, teachers: swapTeacherCodes(candidate, task), receivers: receiverCodesOf(candidate.coTeaching, initiatorCodeOf(task)) },
      { index: 1, key: `${keyBase}::mutual:target`, label: "我的原課務", lesson: task?.lesson, fixedDate: task?.date },
    ];
  }
  return [{ index: 0, key: keyBase, label: "調課對應課程", lesson: candidate.reciprocal ?? task?.lesson, teachers: swapTeacherCodes(candidate, task), receivers: receiverCodesOf(candidate.coTeaching, initiatorCodeOf(task)) }];
}

function planningDateOptions(candidate, task) {
  if (candidate?.reciprocal && candidate.type !== "多角調") return segmentDateOptions(candidatePlanningSegments(candidate, task)[0], task);
  return planningDateOptionsForLesson(candidate?.reciprocal ?? task?.lesson, task);
}

function ensureCandidatePlanSegment(candidate, task, segment) {
  const key = segment.key;
  if (!state.candidatePlanDates.has(key)) {
    const savedSegment = Array.isArray(candidate.plannedSegmentDates)
      ? candidate.plannedSegmentDates.find((item) => item?.index === segment.index)
      : null;
    const savedDates = Array.isArray(savedSegment?.dates)
      ? savedSegment.dates
      : segment.index === 0 && Array.isArray(candidate.plannedDates)
      ? candidate.plannedDates
      : [];
    if (segment.fixedDate) state.candidatePlanDates.set(key, new Set([segment.fixedDate]));
    else if (savedDates.length) state.candidatePlanDates.set(key, new Set(savedDates));
    else state.candidatePlanDates.set(key, new Set()); // 不替使用者預選日期，由使用者從合法日期中自行選擇。
  }
  return state.candidatePlanDates.get(key);
}

function ensureCandidatePlan(candidate, task) {
  const segment = candidatePlanningSegments(candidate, task)[0];
  return segment ? ensureCandidatePlanSegment(candidate, task, segment) : new Set();
}

function candidateDisplayLesson(candidate, task) {
  return candidate.reciprocal ?? task.lesson;
}

function candidateDisplaySignature(candidate, task) {
  const lesson = candidateDisplayLesson(candidate, task);
  // 代課候選都指向同一堂原課務；必須依教師區分，否則所有代課教師會被合併成一個選項。
  const teacherKey = candidate.type === "代課" ? candidate.teacher?.code ?? "" : "";
  return [candidate.type, candidate.schoolAssignment ? "school" : "teacher", teacherKey, lesson.classCode, lesson.course, lesson.teacherCode].join("|");
}

function uniqueDisplayedOptions(options, task) {
  const grouped = new Map();
  options.forEach((entry) => {
    const signature = candidateDisplaySignature(entry.candidate, task);
    const existing = grouped.get(signature);
    if (existing) existing.alternativeCount += 1;
    else grouped.set(signature, { ...entry, alternativeCount: 1 });
  });
  return [...grouped.values()];
}

function sameDisplayedLesson(left, right) {
  if (!left || !right) return false;
  return left.classCode === right.classCode &&
    left.course === right.course &&
    left.teacherCode === right.teacherCode;
}

function renderCandidateOption(candidate, index, task, multiple = false, duplicateLesson = false, alternativeCount = 1) {
  const key = candidateKey(candidate);
  const locked = getTaskProposal(task.id)?.status === "confirmed";
  const selected = locked || state.selectedCandidateKeys.has(key);
  ensureCandidatePlan(candidate, task);
  const lesson = candidateDisplayLesson(candidate, task);
  const lines = displayLines(lesson);
  // 目前已由處理方式篩選限定為調課時，不再重複標示「調課」。
  const optionLabel = candidate.schoolAssignment ? "學校排代" : candidate.type === "調課" ? "" : candidate.type;
  const isSubstitute = candidate.type === "代課";
  // 精簡標示時一定要有文字；課程本身已顯示在格子上，因此只標示處理方式或代課教師。
  const compactLabel = candidate.schoolAssignment
    ? "學校排代"
    : isSubstitute
    ? `${candidate.teacher?.name ?? ""}（代）`
    : candidatePlanningSegments(candidate, task).some((item) => !item.fixedDate) && !candidatePlanningSegments(candidate, task).filter((item) => !item.fixedDate).every((item) => (state.candidatePlanDates.get(item.key)?.size ?? 0) > 0)
    ? "選日期"
    : candidate.type;
  const compact = duplicateLesson || isSubstitute || candidate.schoolAssignment;
  const display = compact
    ? `<span class="option-compact"><strong>${escapeHtml(compactLabel)}</strong></span>`
    : multiple
    ? `<span class="option-slash">${lines.join(" / ")}</span>`
    : `<span class="option-lines">${lines.map((line) => `<span>${line}</span>`).join("")}</span>`;
  const angleLabel = candidate.type === "多角調" && candidate.angle ? `${candidate.angle}角調` : compact ? "" : optionLabel;
  const branch = candidate.firstAdjustment ?? candidate;
  const directCount = candidate.directChildCount ?? candidate.childCount ?? branch.directChildCount ?? branch.childCount;
  const totalCount = candidate.descendantCount ?? candidate.totalDescendantCount ?? branch.descendantCount ?? branch.totalDescendantCount;
  const branchLabel = candidate.type === "多角調" && directCount != null
    ? ` · ${cappedCount(directCount)}${totalCount != null ? `（${cappedCount(totalCount)}）` : ""}`
    : "";
  const planSegment = candidate.type === "代課" || candidate.schoolAssignment ? null : candidatePlanningSegments(candidate, task).find((item) => !item.fixedDate);
  const planned = planSegment ? [...(state.candidatePlanDates.get(planSegment.key) ?? [])].sort() : [];
  const dateHtml = planned.length ? `<small class="option-date">${planned.map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`).join("、")}</small>` : "";
  // 已勾選但還沒選日期：提示再點一次可以選日期。
  const hintHtml = selected && !locked && planSegment && !planned.length && !(compact && compactLabel === "選日期") ? '<small class="option-hint">選日期</small>' : "";
  const optionMeta = [angleLabel, branchLabel, alternativeCount > 1 ? ` · ${alternativeCount} 個可行時段` : ""].filter(Boolean).join("");
  // 與已確認的其他課務衝堂：紅色外框、不可選；點一下可選擇「改為此節」。
  const conflict = locked ? null : candidateConflict(candidate, task);
  const claims = conflict || locked ? [] : candidateClaims(candidate, task);
  const claimHtml = claims.length ? `<small class="option-claim">課${claims.map((proposal) => escapeHtml(taskDisplayNumber(proposal.targetTaskId))).join("、")}也候選</small>` : "";
  if (conflict) {
    const open = state.conflictOpenKey === key;
    const conflictNumber = escapeHtml(taskDisplayNumber(conflict.targetTaskId));
    // 同一堂課每週都有，改到沒被占用的日期就能避開衝堂（月曆只列出可選日期）。
    const canChangeDate = candidatePlanningSegments(candidate, task).some((item) => !item.fixedDate && segmentDateOptions(item, task).length > 0);
    return `<label class="board-option conflict" data-conflict-key="${escapeHtml(key)}" title="與課${conflictNumber}衝堂">
    <input type="checkbox" data-candidate-index="${index}" data-candidate-key="${escapeHtml(key)}" disabled>
    ${display}<small class="option-conflict">與課${conflictNumber}衝堂</small>${open ? `<span class="conflict-actions">${canChangeDate ? `<button type="button" class="button button-primary conflict-switch" data-change-date="${escapeHtml(key)}">改日期</button>` : ""}<button type="button" class="button ${canChangeDate ? "button-secondary" : "button-primary"} conflict-switch" data-switch-proposal="${escapeHtml(conflict.id)}" data-switch-candidate-key="${escapeHtml(key)}">改為此節</button></span>` : ""}
  </label>`;
  }
  return `<label class="board-option ${selected ? "selected" : ""}">
    <input type="checkbox" data-candidate-index="${index}" data-candidate-key="${escapeHtml(key)}" ${selected ? "checked" : ""} ${locked ? "disabled" : ""}>
    ${display}${optionMeta ? `<small>${escapeHtml(optionMeta)}</small>` : ""}${dateHtml}${hintHtml}${claimHtml}
  </label>`;
}

function renderWeeklyBoard(board = $("weeklyBoard"), tabs = $("weekTabs")) {
  if (!board) return;
  const task = activeTask();
  const office = state.officeView ? officeOverlays() : null;
  // 全局視角也依週分頁：每一週只顯示該週的調代課（含範圍外的回補週）。
  const starts = office ? officeWeekStarts(office.overlays) : weekStarts();
  if (!starts.includes(state.activeWeekStart)) {
    const withEvents = office ? starts.find((start) => [...office.overlays.values()].flat().some((item) => officeItemWeek(item) === start)) : "";
    state.activeWeekStart = task?.date && starts.includes(weekStartForDate(task.date)) ? weekStartForDate(task.date) : (withEvents || starts[0]);
  }
  const eventCount = (start) => office ? [...office.overlays.values()].flat().filter((item) => officeItemWeek(item) === start && item.kind !== "pending").length : 0;
  if (tabs) tabs.innerHTML = starts.map((start, index) => { const week = weekInfoForDate(state.model, start); const count = eventCount(start); return `<button type="button" role="tab" aria-selected="${start === state.activeWeekStart}" class="week-tab ${start === state.activeWeekStart ? "active" : ""}" data-week-start="${start}"><strong>第 ${week?.weekNumber ?? index + 1} 週${week?.label ? ` · ${escapeHtml(week.label)}` : ""}</strong><span>${shortDate(start)}–${shortDate(addDays(start, 4))}${office && count ? ` · ${count} 筆` : ""}</span></button>`; }).join("");
  if (office) { renderOfficeView(board, starts, office.overlays, office.entries); return; }
  const officeDetails = $("officeDetails");
  if (officeDetails) officeDetails.hidden = true;
  const boardTeacherCode = state.boardTeacherCode || state.currentTeacherCode;
  const savedProposal = task ? getTaskProposal(task.id) : null;
  // 多角調：建鏈時畫下一層的選項；黃色／已確認時畫整條調課鏈。兩者都不畫一般候選。
  const build = multiBuild();
  const ask = chainAskModel();
  const chain = !ask && savedProposal && isMultiProposal(savedProposal) ? multiChainItems(savedProposal) : null;
  // 詢問某位老師時，起點格要寫出他在這一節「要改上的課」（第 2 位起是上一位老師的課，不是我的課）
  // 與「原本的課」（箭頭 1 要換出去的那堂；最後一位這節沒課），被問的人才看得懂是跟誰換。
  const askedLayers = chain?.progress.current
    ? multiChainLayers(proposalCandidates(savedProposal)[chain.progress.pickIndex]) : null;
  const askedLeg = askedLayers?.[chain.progress.current - 1];
  const askedOwn = askedLeg
    ? { name: askedLeg.toTeacherName ?? "", first: chain.progress.current === 1, last: chain.progress.lastLayer, incoming: askedLeg.fromLesson, own: askedLayers[chain.progress.current]?.fromLesson } : null;
  let candidates = build || chain || ask ? [] : task ? (savedProposal ? displayProposalCandidates(savedProposal) : visibleCandidates()) : [];
  // 待詢問課務一次只處理一個方案：選定後只顯示該方案，其餘方案在取消勾選後才回到我的週課表。
  if (savedProposal?.status === "confirming") {
    const picked = candidates.filter((candidate) => state.selectedCandidateKeys.has(candidateKey(candidate)));
    if (picked.length) candidates = picked.slice(0, 1);
  }
  const optionsBySlot = new Map();
  candidates.forEach((candidate, index) => {
    const key = candidateBoardSlot(candidate, task);
    const values = optionsBySlot.get(key) ?? [];
    values.push({ candidate, index });
    optionsBySlot.set(key, values);
  });
  const days = boardDays();
  board.className = "weekly-board";
  board.style.setProperty("--board-day-count", String(days.length));
  // 日期顯示來源：已選定的調課日期，加上有課務的日期。
  const selectedPlanDates = new Set([...state.candidatePlanDates.values()].flatMap((dates) => [...dates]));
  // 方案中實際選定的調課／代課日期（不含原課務日期）。
function proposalChosenDates(proposal) {
  const dates = new Set();
  const add = (value) => { if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) dates.add(value); };
  for (const candidate of displayProposalCandidates(proposal)) {
    add(candidate.targetDate);
    add(candidate.reciprocal?.date);
    for (const leg of candidate.legs ?? []) { add(leg.adjustmentDate); add(leg.toDate); }
    for (const segment of candidate.plannedSegmentDates ?? []) for (const date of segment?.dates ?? []) add(date);
  }
  return [...dates];
}

// 有課務的日期也顯示（需處理、待確認、已處理皆然），讓使用者知道哪一天有要處理的課；沒有課務、未選定的日期只留「週X」。
  for (const item of getTasks()) {
    if (item.date) selectedPlanDates.add(item.date);
  }
  // 已確認／已存的方案所選的日期也要顯示（確認後會清空預計選擇，因此從方案本身取得）。
  for (const proposal of state.proposals) {
    if (["reverted", "failed"].includes(proposal.status) || taskFromProposal(proposal)?.lesson.teacherCode !== state.currentTeacherCode) continue;
    for (const date of proposalChosenDates(proposal)) selectedPlanDates.add(date);
  }
  let html = '<div class="board-head">節次</div>';
  for (const day of days) {
    const boardDate = weekDateForDay(state.activeWeekStart, day) || boardDateForDay(day);
    // 只有被選定為調課日期的那天顯示日期；其他天留同高的空白，讓「週X」等高對齊。
    const showDate = Boolean(boardDate) && selectedPlanDates.has(boardDate) && boardTeacherCode === state.currentTeacherCode;
    html += `<div class="board-head">${DAY_LABELS[day]}<small${showDate ? "" : ' class="head-date-empty" aria-hidden="true"'}>${showDate ? escapeHtml(officeDateText(boardDate)) : "&nbsp;"}</small></div>`;
  }
  for (const period of availablePeriods()) {
    html += `<div class="board-cell period-head">第 ${period} 節</div>`;
    for (const day of days) {
      const boardDate = weekDateForDay(state.activeWeekStart, day) || boardDateForDay(day, task?.date);
      const lesson = lessonsAt(state.model, boardTeacherCode, day, period, boardDate)[0];
      const slot = slotKey(day, period);
      const taskInCell = boardTeacherCode === state.currentTeacherCode ? tasksAtSlot(day, period, boardDate)[0] : null;
      const askCell = ask ? chainAskCellHtml(ask, day, period, lesson) : "";
      if (askCell) {
        html += `<div class="board-cell chain-ask-cell">${askCell}</div>`;
        continue;
      }
      const relatedTask = !ask && !taskInCell && task && boardTeacherCode !== state.currentTeacherCode &&
        task.date === boardDate && task.lesson.day === day && task.lesson.period === period ? task : null;
      const options = uniqueDisplayedOptions(optionsBySlot.get(slot) ?? [], task);
      const displayTask = taskInCell || relatedTask;
      const chainHtml = build ? multiBuildOptionsHtml(build, day, period) : chain ? multiChainItemsHtml(savedProposal, chain, day, period) : "";
      // 建鏈時，這位老師在原節次的課就是要被釋放的那一堂。
      const blockedHere = build && lesson?.id === build.tree.blockedLesson.id;
      // 上一層已談定要換出去的課（與紅格下方換進來的課同樣刷淡，另有灰色虛線雙箭頭），讓人看出剩下要調開的是哪一堂。
      const settledHere = build && lesson?.id && lesson.id === build.settled?.id;
      const classes = ["board-cell", displayTask ? taskStatusClass(displayTask.id) : "", displayTask && task && displayTask.id === task.id ? "active-task" : "", relatedTask ? "related-task" : "", options.length || chainHtml ? "has-options" : "", blockedHere ? "multi-blocked" : "", settledHere ? "chain-settled" : ""].filter(Boolean).join(" ");
      const optionsHtml = (options.length ? `<div class="cell-options">${options.map(({ candidate, index, alternativeCount }) => renderCandidateOption(candidate, index, task, options.length > 1, sameDisplayedLesson(lesson, candidateDisplayLesson(candidate, task)), alternativeCount)).join("")}</div>` : "")
        + chainHtml;
      const taskStatus = displayTask ? statusForTask(displayTask.id) : null;
      const taskNote = taskStatus ? `${taskStatus.cellLabel && boardTeacherCode === state.currentTeacherCode ? `<span class="cell-note">${escapeHtml(taskStatus.cellLabel)}</span>` : ""}${cellTypeBadge(taskStatus.typeTag)}` : "";
      const taskAttr = taskInCell
        ? ` data-task-id="${escapeHtml(taskInCell.id)}" tabindex="0" role="button" aria-label="開啟第 ${taskInCell.lesson.period} 節 ${escapeHtml(displayLines(taskInCell.lesson).join(" "))} 的課務設定（${escapeHtml(statusForTask(taskInCell.id).statusWord)}）"`
        : "";
      const taskNumber = displayTask ? `<span class="task-number">${escapeHtml(taskDisplayNumber(displayTask.id))}</span>` : "";
      // 課名一律保留在格子上；候選若就是這堂課，只在下方顯示精簡勾選列，不再把課名清空。
      const askedCell = askedOwn && taskInCell && task && taskInCell.id === task.id;
      // 建鏈時的紅格：上段「要空出」的課（醒目），下段「因為改上」換進來的課（淡）；已談定的那格標層數。
      const cellContent = blockedHere ? `<span class="chain-free-label">要空出</span>${renderCellLines(lesson)}`
        : settledHere ? `${chainLayerTag(`第${build.layer - 1}層 已談定`)}${renderCellLines(lesson)}`
        : askedCell && lesson ? (askedOwn.first ? `<span class="chain-free-label">換進來（2）</span>${renderCellLines(lesson)}` : `<div class="chain-cell-dim">${renderCellLines(lesson)}</div>`)
        : lesson ? renderCellLines(lesson) : relatedTask ? "" : renderCellLines(null);
      const relatedContent = blockedHere && relatedTask
        ? `<div class="related-task-lines"><span class="chain-free-label">因為改上${build.layer === 2 ? "（你的課）" : ""}</span><strong class="related-date">${escapeHtml(officeDateText(relatedTask.date))}</strong>${renderCellLines(build.incoming)}</div>`
        : askedCell
        ? `${askedOwn.first || !askedOwn.incoming ? "" : `<div class="related-task-lines"><span class="chain-free-label">${escapeHtml(askedOwn.name)}改上${askedOwn.last ? "" : "（2）"}</span>${renderCellLines(askedOwn.incoming)}</div>`}${askedOwn.own ? `<div class="related-task-lines chain-asked-own"><span class="chain-free-label">${escapeHtml(askedOwn.name)}原本這節（換出去 1）</span>${renderCellLines(askedOwn.own)}</div>` : ""}`
        : relatedTask
        ? `<div class="related-task-lines${lesson ? "" : " standalone"}"><strong class="related-date">${escapeHtml(officeDateText(relatedTask.date))}</strong>${renderCellLines(relatedTask.lesson)}</div>`
        : "";
      // 第八節校曆沒開課的日子：即使那天沒有課也在右下角標「未開課」。
      const eighthClosed = period === 8 && Boolean(boardDate) && !isEighthPeriodOpen(state.model, boardDate, period);
      const closedTag = eighthClosed ? '<span class="cell-tag cell-tag-closed">未開課</span>' : "";
      html += `<div class="${classes}${eighthClosed ? " eighth-closed" : ""}"${taskAttr}>${taskNumber}${cellContent}${relatedContent}${taskNote}${optionsHtml}${closedTag}</div>`;
    }
  }
  board.innerHTML = html;
  drawChainArrows(board);
  // 版面寬度改變（旋轉手機、拉窗格）時重畫箭頭；全局視角共用同一個觀察者。
  if (!board.chainArrowObserver && typeof ResizeObserver === "function") {
    board.chainArrowObserver = new ResizeObserver(() => drawChainArrows(board));
    board.chainArrowObserver.observe(board);
  }
}

// 詳細面板只顯示已選的日期；選日期的唯一方式是點課表上的對應課（可重複點選更改）。
function renderPlanningDates(candidate, task, finalizing = false) {
  if (candidate.type === "代課") return `<div class="plan-date-note">代課日期：${escapeHtml(formatDate(task.date))}</div>`;
  if (!finalizing) return "";
  return candidatePlanningSegments(candidate, task).map((segment) => {
    if (segment.fixedDate) return `<div class="plan-date-note">${escapeHtml(segment.label)}：${escapeHtml(formatDate(segment.fixedDate))}（固定為本課務日期）</div>`;
    const dates = [...ensureCandidatePlanSegment(candidate, task, segment)].sort();
    if (finalizing === "done") return `<div class="plan-date-note">${escapeHtml(segment.label)}：${dates.map((date) => escapeHtml(formatDate(date))).join("、") || "未選日期"}</div>`;
    return dates.length
      ? `<div class="plan-date-note">${escapeHtml(segment.label)}：<strong>${dates.map((date) => escapeHtml(formatDate(date))).join("、")}</strong>（再點一次課表上的課可更改）</div>`
      : `<div class="plan-date-note">${escapeHtml(segment.label)}：尚未選日期</div>`;
  }).join("");
}

function renderCandidateWeek(candidate, task, selectedRelatedCandidates = [candidate], allRelatedCandidates = selectedRelatedCandidates) {
  const teacherCode = candidate.teacher.code;
  const contextWeekType = weekInfoForDate(state.model, task.date)?.weekType || "";
  const proposal = getTaskProposal(task.id);
  const linkedClass = proposal?.status === "confirmed" ? "linked-done" : proposal?.status === "confirming" ? "linked-waiting" : "linked-option";
  const selectedSlots = new Set(selectedRelatedCandidates.filter((item) => item.teacher.code === teacherCode && item.reciprocal).map((item) => slotKey(item.reciprocal.day, item.reciprocal.period)));
  const allSlots = new Set(allRelatedCandidates.filter((item) => item.teacher.code === teacherCode && item.reciprocal).map((item) => slotKey(item.reciprocal.day, item.reciprocal.period)));
  const days = boardDays();
  let html = `<div class="helper-week" style="--board-day-count:${days.length}"><div class="mini-head">節</div>`;
  for (const day of days) html += `<div class="mini-head">${DAY_LABELS[day]}</div>`;
  for (const period of availablePeriods()) {
    html += `<div class="mini-period">${period}</div>`;
    for (const day of days) {
      const helperDate = boardDateForDay(day, day === task.lesson.day ? task.date : candidate.reciprocal?.date ?? "");
      const lesson = lessonsAt(state.model, teacherCode, day, period, helperDate, contextWeekType)[0];
      const isTarget = day === task.lesson.day && period === task.lesson.period;
      const slot = slotKey(day, period);
      const isReciprocal = allSlots.has(slot);
      const isSelectedReciprocal = selectedSlots.has(slot);
      const linked = isTarget || isReciprocal;
      const cellColor = isTarget || isSelectedReciprocal ? linkedClass : isReciprocal ? "linked-option-soft" : "";
      const content = lesson
        ? `${renderCellLines(lesson)}${isTarget && !isReciprocal ? '<span class="need-help">需先釋放</span>' : ""}`
        : isTarget ? `${renderCellLines(task.lesson)}<span class="need-help">需要協助</span>` : renderCellLines(null);
      html += `<div class="mini-cell ${linked ? cellColor : ""} ${isTarget ? "need-help-cell" : ""}">${content}</div>`;
    }
  }
  return `${html}</div><p class="helper-week-note">${escapeHtml(candidate.teacher.name)} 的週課表；標示「需要協助」的空堂是目前課務。</p>`;
}

function renderCandidates() {
  const task = activeTask();
  const list = $("candidateList");
  if (!task) {
    $("candidateCount").textContent = "0";
    list.className = "candidate-list empty-list";
    list.textContent = "請先點選週課表上的紅色課務。";
    list.hidden = true;
    return;
  }
  const proposal = getTaskProposal(task.id);
  const allCandidates = proposal ? proposalCandidates(proposal) : visibleCandidates();
  const candidates = proposal ? displayProposalCandidates(proposal) : allCandidates;
  const selected = proposal
    ? proposal.status === "confirming"
      ? (candidates.length === 1 ? candidates : candidates.filter((candidate) => state.selectedCandidateKeys.has(candidateKey(candidate))).slice(0, 1))
      : candidates
    : allCandidates.filter((candidate) => state.selectedCandidateKeys.has(candidateKey(candidate)));
  $("candidateCount").textContent = String(candidates.length);
  // 明細只在有勾選方案或已確認方案時出現，選擇仍在週課表上完成。
  // 送出前的單純方案（調課／互代／代課／學校排代）不再顯示明細：課程已在格子上，取消選取在日期選單內。
  // 已保存的方案（確認／退回／撤回）與多角調（逐層流程、記錄失敗）仍需要明細。
  // 多角調的進度、失敗與確認都在週課表上方的調課鏈列處理，不用明細卡。
  list.hidden = !selected.length || !proposal || isMultiProposal(proposal);
  if (!candidates.length) {
    list.className = "candidate-list empty-list";
    list.textContent = proposal ? "這堂課沒有保存的預計方案。" : "目前沒有符合篩選條件的方案，請調整處理方式、星期或教師篩選。";
    return;
  }
  if (list.hidden) {
    list.innerHTML = "";
    return;
  }
  list.className = "candidate-list";
  const intro = proposal
    ? proposal.status === "confirmed"
      ? `<p class="selection-note">已確認方案${allCandidates.length > 1 ? `；其他 ${allCandidates.length - 1} 個候選保留在協商紀錄` : ""}。</p>`
      : `<p class="selection-note">已保存 ${candidates.length} 個方案；目前處理 1 個。</p>`
    : `<p class="selection-note">已勾選 ${selected.length} 個方案。</p>`;
  list.innerHTML = intro + selected.map((candidate) => {
    const candidateIndex = proposal
      ? proposalCandidates(proposal).findIndex((item) => candidateKey(item) === candidateKey(candidate))
      : candidates.indexOf(candidate);
    const style = candidate.type === "代課" ? "substitute" : candidate.type === "多角調" ? "multi" : "";
    const candidateName = candidate.schoolAssignment
      ? candidate.assignedTeacher?.name ? `${candidate.assignedTeacher.name}（代）／學校排代` : "學校排代"
      : candidate.teacher.name;
    const reciprocal = candidate.reciprocal ? `<div class="candidate-detail">對應課：${displayLines(candidate.reciprocal).join(" · ")}（${escapeHtml(DAY_LABELS[candidate.reciprocal.day])}第 ${escapeHtml(candidate.reciprocal.period)} 節）</div>` : "";
    const coTeaching = candidate.coTeaching?.requiresAllTeachers
      ? `<div class="candidate-detail">協同授課：${escapeHtml(candidate.coTeaching.targetTeacherCodes.map(getTeacherName).join("、"))} ↔ ${escapeHtml(candidate.coTeaching.reciprocalTeacherCodes.map(getTeacherName).join("、"))}；調課時需全體教師在新時段空堂</div>`
      : candidate.coTeaching?.substituteSingle
      ? `<div class="candidate-detail">協同授課代課：只需安排這位代課教師，另一位協同教師照常授課</div>`
      : "";
    const chainSteps = candidate.displayChain?.length ? candidate.displayChain : candidate.chain?.length ? candidate.chain : candidate.legs;
    const chain = chainSteps?.length ? `<ol class="chain-list">${chainSteps.map((step) => {
      if (step.leftTeacher || step.rightTeacher || step.fromTeacher || step.toTeacher || step.fromTeacherCode || step.toTeacherCode) {
        const left = step.leftTeacher?.name ?? step.fromTeacher?.name ?? step.fromTeacherName ?? step.teacherName ?? "";
        const right = step.rightTeacher?.name ?? step.toTeacher?.name ?? step.toTeacherName ?? "";
        const leftLesson = step.leftLesson ?? step.fromLesson ?? step.covers;
        const rightLesson = step.rightLesson ?? step.toLesson;
        return `<li>${escapeHtml(left)} ↔ ${escapeHtml(right)}：${displayLines(leftLesson).join("／")}${rightLesson ? ` ↔ ${displayLines(rightLesson).join("／")}` : ""}</li>`;
      }
      return `<li>${escapeHtml(step.teacherName ?? step.teacher?.name ?? "")}：${escapeHtml(step.type === "release" ? "先釋放空堂" : "回補")} ${displayLines(step.covers).join("／")}（${escapeHtml(DAY_LABELS[step.day] ?? `週${step.day}`)}第 ${escapeHtml(step.period)} 節）</li>`;
    }).join("")}</ol>` : "";
    const finalButton = proposal?.status === "confirming" ? `<button class="button button-secondary" data-revert-proposal="${escapeHtml(proposal.id)}">退回需處理</button>` : "";
    const withdrawButton = proposal?.status === "confirmed" && proposal.finalCandidateIndex === candidateIndex ? `<button class="button button-secondary" data-revert-proposal="${escapeHtml(proposal.id)}">撤回已確認方案，退回待處理</button>` : "";
    // Site 瀏覽器不支援 window.prompt()，改用頁內輸入框回報實際代課教師。
    const reportSchoolButton = proposal?.status === "confirmed" && candidate.schoolAssignment ? `<input class="report-school-input" data-report-input="${escapeHtml(proposal.id)}" type="search" placeholder="實際代課教師姓名或代碼" aria-label="實際代課教師姓名或代碼" value="${escapeHtml(candidate.assignedTeacher?.name ?? "")}"><button class="button button-secondary" data-report-school="${escapeHtml(proposal.id)}" data-candidate-index="${candidateIndex}">回報實際代課教師</button>` : "";
    const failControls = proposal?.status === "confirming" ? `<input class="report-school-input" data-fail-reason type="text" maxlength="80" placeholder="失敗原因（例如：對方不同意）" aria-label="失敗原因"><button class="button button-secondary" data-fail-option>記錄失敗</button>` : "";
    const removeButton = !proposal ? `<button class="button button-secondary" data-remove-candidate="${escapeHtml(candidateKey(candidate))}">取消勾選</button>` : "";
    return `<article class="candidate-card ${style}">
      <div class="candidate-top"><div class="candidate-title">${escapeHtml(candidate.type)} · ${escapeHtml(candidateName)}${candidate.angle ? `<span class="candidate-angle">${escapeHtml(candidate.angle)}角調</span>` : ""}</div><span class="status-pill">${proposal?.status === "confirmed" && proposal.finalCandidateIndex === candidateIndex ? "已確認" : proposal ? "待確認" : "已選"}</span></div>
      <div class="candidate-label">${escapeHtml(candidate.label)}</div>
      ${coTeaching}
      ${reciprocal}${chain}
      ${renderPlanningDates(candidate, task, proposal?.status === "confirmed" ? "done" : proposal?.status === "confirming")}
      ${candidate.type === "多角調" || candidate.schoolAssignment || proposal ? "" : `<details class="helper-details"><summary>查看${escapeHtml(candidate.teacher.name)}的週課表</summary>${renderCandidateWeek(candidate, task, selected, candidates)}</details>`}
      <div class="candidate-actions">${removeButton}${failControls}${finalButton}${withdrawButton}${reportSchoolButton}</div>
    </article>`;
  }).join("");
  if (!proposal && !selected.length) list.innerHTML += '<p class="empty-list">目前尚未勾選方案。</p>';
}

function renderTaskView() {
  const view = $("taskView");
  const task = activeTask();
  if (!view) return;
  view.hidden = !task;
  if (!task) return;
  const status = statusForTask(task.id);
  const [className, course, teacher] = displayLines(task.lesson);
  $("taskViewTitle").textContent = `#${taskDisplayNumber(task.id)} · ${formatDate(task.date)} · 第 ${task.lesson.period} 節`;
  $("taskViewStatus").textContent = status.label;
  $("taskViewSummary").innerHTML = `<span>${className}</span><span>${course}</span><span>${teacher}</span>${lessonKindLabel(task.lesson) ? `<span class="running-badge">【${lessonKindLabel(task.lesson)}】</span>` : ""}`;
}

function mountTaskView() {
  const view = $("taskView");
  const host = $("workbenchTools");
  if (view && host && view.parentElement !== host) host.appendChild(view);
  // 方案明細（日期、多角調逐層、確認／撤回）放在週課表下方，不擠進標頭工具列。
  const list = $("candidateList");
  const board = $("weeklyBoard");
  if (list && board && list.previousElementSibling !== board) board.after(list);
  if (board && !$("multiChainBar")) board.insertAdjacentHTML("beforebegin", '<div id="multiChainBar" class="chain-bar" aria-live="polite" hidden></div>');
  const history = $("taskHistory");
  if (history && list && history.previousElementSibling !== list) list.after(history);
}

// 溯源以「課」為單位：只顯示在該堂課的設定頁，不放在主頁面。
function proposalHistoryLabel(proposal) {
  const candidates = proposalCandidates(proposal);
  const candidate = candidates[proposal.finalCandidateIndex ?? 0] ?? candidates[0] ?? {};
  const names = [...new Set(candidates.map((item) => item.schoolAssignment ? "學校排代" : item.teacher?.name).filter(Boolean))];
  const who = proposal.status === "confirmed" ? confirmedTaskLabel(candidate) : names.join("、") || "未指定教師";
  return `${candidate.type ?? "方案"} · ${who}`;
}

function renderTaskHistory() {
  const box = $("taskHistory");
  if (!box) return;
  const task = activeTask();
  if (!task || chainAskModel()) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  const proposals = state.proposals.filter((proposal) => proposal.targetTaskId === task.id);
  const branches = state.multiFailedBranches.filter((item) => item.taskId === task.id);
  const total = proposals.length + branches.length;
  // 有待確認方案時預設展開，方便直接記錄失敗或退回；其餘維持使用者上次的展開狀態。
  const wasOpen = proposals.some((proposal) => proposal.status === "confirming") || (box.querySelector("details")?.open ?? false);
  const statusLabels = { confirmed: "已確認", failed: "協商失敗", reverted: "已退回", confirming: "待確認" };
  const cards = proposals.map((proposal) => {
    const events = (proposal.events ?? []).slice().reverse().map((event) => `<li><span>${escapeHtml(event.action)}${event.reason ? `（${escapeHtml(event.reason)}）` : ""}</span><time>${escapeHtml(formatTime(event.at))}</time></li>`).join("");
    const actions = proposal.status === "confirming"
      ? `<div class="history-actions"><button class="button button-secondary" data-revert-proposal="${escapeHtml(proposal.id)}">退回需處理</button></div>`
      : proposal.status === "confirmed"
      ? `<div class="history-actions"><button class="button button-secondary" data-revert-proposal="${escapeHtml(proposal.id)}">撤回已確認方案</button></div>`
      : "";
    const reason = proposal.reason ? `<div class="history-meta">原因：${escapeHtml(proposal.reason)}</div>` : "";
    return `<article class="history-card ${escapeHtml(proposal.status)}">
      <div class="history-top"><div class="history-title">${escapeHtml(proposalHistoryLabel(proposal))}</div><span class="status-pill">${statusLabels[proposal.status] ?? escapeHtml(proposal.status)}</span></div>
      ${isMultiProposal(proposal) ? chainStripHtml(proposalChainChips(proposal)) : ""}
      <div class="history-meta">共 ${proposalCandidates(proposal).length} 個選項 · 建立 ${escapeHtml(formatTime(proposal.createdAt))}</div>${reason}
      <ol class="history-events">${events}</ol>${actions}
    </article>`;
  });
  const branchCards = branches.map((item) => `<article class="history-card failed"><div class="history-top"><div class="history-title">多角調分支失敗</div><span class="status-pill">${item.restoredAt ? "已復原" : "協商失敗"}</span></div><div class="history-meta">原因：${escapeHtml(item.reason || "未填寫原因")} · ${escapeHtml(formatTime(item.at))}${item.restoredAt ? ` · 復原於 ${escapeHtml(formatTime(item.restoredAt))}` : ""}</div>${item.restoredAt ? "" : `<div class="history-actions"><button class="button button-secondary" data-restore-branch="${escapeHtml(item.key)}">復原此分支</button></div>`}</article>`);
  box.hidden = false;
  box.innerHTML = `<details class="task-history-details"${wasOpen ? " open" : ""}><summary>這堂課的協商紀錄（${total}）</summary><div class="history-list">${total ? [...cards, ...branchCards].join("") : '<p class="empty-list">這堂課還沒有協商紀錄。</p>'}</div></details>`;
}

function taskFromProposal(proposal) {
  const current = getTask(proposal.targetTaskId);
  if (current) return current;
  const separator = String(proposal.targetTaskId ?? "").indexOf("::");
  if (separator < 0) return null;
  const date = proposal.targetTaskId.slice(0, separator);
  const lessonId = proposal.targetTaskId.slice(separator + 2);
  const base = state.model.lessons.find((item) => item.id === lessonId);
  const lesson = base && lessonsAt(state.model, base.teacherCode, base.day, base.period, date).find((item) => item.id === lessonId);
  return lesson ? { id: proposal.targetTaskId, date, lesson } : null;
}

function officeDateText(date) {
  return date ? date.slice(5).replace("-", "/") : "";
}

function officePlanDates(candidate, task) {
  const dates = [...new Set((candidate.plannedDates ?? []).filter(Boolean))];
  return dates.length ? dates : [task.date].filter(Boolean);
}

function officePairClass(candidate, index) {
  if (candidate.type === "代課") return "office-substitute";
  if (candidate.type === "互代") return `office-mutual-${index % 4}`;
  if (candidate.type === "多角調") return `office-multi-${index % 4}`;
  return `office-swap-${index % 8}`;
}

function officeRecords() {
  return state.proposals.flatMap((proposal, index) => {
    if (proposal.status !== "confirmed") return [];
    const task = taskFromProposal(proposal);
    const candidates = proposalCandidates(proposal);
    const candidate = candidates[proposal.finalCandidateIndex ?? 0] ?? candidates[0];
    if (!task || !candidate || task.lesson.teacherCode !== state.currentTeacherCode) return [];
    return [{ proposal, task, candidate, pairClass: officePairClass(candidate, index) }];
  });
}

function exportWeekFileName(weekStart) {
  const rocYear = Number(weekStart.slice(0, 4)) - 1911;
  return `${currentTeacher()?.name ?? "教師"}_${rocYear}-${weekStart.slice(5)}_週課表.png`;
}

function exportDrawLines(ctx, lines, x, y, width, lineHeight = 25, color = "#173b4a", weight = "500") {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${Math.max(16, Math.round(width / 18))}px Arial, "Noto Sans TC", sans-serif`;
  ctx.textAlign = "center";
  lines.slice(0, 5).forEach((line, index) => ctx.fillText(String(line ?? ""), x, y + index * lineHeight, width));
}

function exportStatusColors() {
  return colorBlindOn()
    ? { pending: "#f7c9a0", confirming: "#fff59d", confirmed: "#a9cff0" }
    : { pending: "#ffe2e0", confirming: "#fff1bd", confirmed: "#d9f1df" };
}

function exportStatusForTask(task) {
  if (!task) return { fill: "#fffdfa", label: "" };
  const proposal = getTaskProposal(task.id);
  const palette = exportStatusColors();
  if (!proposal) return { fill: palette.pending, label: "待處理" };
  if (proposal.status === "confirmed") return { fill: palette.confirmed, label: "已處理" };
  if (proposal.status === "confirming") return { fill: palette.confirming, label: "待確認" };
  return { fill: palette.pending, label: "待處理" };
}

function exportOverlayMap(weekStart) {
  const overlays = new Map();
  // 紫色只留給多角調，其他方案不用（與 style.css 的 office-* 一致）。
  const colors = ["#f6d58a", "#c9e8f2", "#f2c4c4", "#cce7c7", "#e7d8b8", "#b5e0d8"];
  const multiColors = ["#d3bdf5", "#b79be8", "#e6c3f2", "#c98fe0"];
  let multiCount = 0;
  let otherCount = 0;
  const add = (day, period, item) => {
    if (!day || !period) return;
    const key = `${day}|${period}`;
    overlays.set(key, [...(overlays.get(key) ?? []), item]);
  };
  officeRecords().forEach(({ task, candidate }) => {
    const color = candidate.type === "多角調" ? multiColors[multiCount++ % multiColors.length] : colors[otherCount++ % colors.length];
    if (candidate.type === "多角調") {
      const number = taskDisplayNumber(task.id);
      multiChainMoves(candidate, task.date).forEach(({ layer, out, back }) => [out, back].forEach((move) => {
        const date = move.date || weekDateForDay(weekStartForDate(task.date), move.lesson?.day);
        if (weekStartForDate(date) === weekStart) add(move.lesson?.day, move.lesson?.period, { color, date, label: `#${number}-${layer} 改由 ${move.takenBy} 上`, lesson: move.lesson });
      }));
      return;
    }
    if (weekStartForDate(task.date) === weekStart) {
      add(task.lesson.day, task.lesson.period, {
        color,
        date: task.date,
        label: candidate.schoolAssignment ? "學校排代" : `${candidate.type}：${candidate.assignedTeacher?.name ?? candidate.teacher?.name ?? ""}`,
        lesson: task.lesson,
      });
    }
    if (candidate.reciprocal) {
      // 互代的 plannedDates 也含原課務日期，回補那堂只認它自己的日期。
      for (const date of candidate.reciprocal.date ? [candidate.reciprocal.date] : officePlanDates(candidate, task)) {
        if (weekStartForDate(date) !== weekStart) continue;
        add(candidate.reciprocal.day, candidate.reciprocal.period, {
          color,
          date,
          label: `${candidate.type}：${currentTeacher()?.name ?? "本人"}`,
          lesson: candidate.reciprocal,
        });
      }
    }
    for (const step of candidate.chain ?? candidate.legs ?? []) {
      for (const lesson of [step.fromLesson, step.toLesson].filter(Boolean)) {
        const date = lesson.date || task.date;
        if (weekStartForDate(date) === weekStart) add(lesson.day, lesson.period, {
          color,
          date,
          label: `${candidate.angle ?? ""}角調：${candidate.type}`,
          lesson,
        });
      }
    }
  });
  return overlays;
}

// 畫布上的雙箭頭：兩端箭頭、線上可選的標籤。詢問圖與週課表圖共用。
function canvasDoubleArrow(ctx, [x1, y1], [x2, y2], { color, label = "", dashed = false }) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash(dashed ? [6, 4] : []);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const [x, y, direction] of [[x1, y1, angle + Math.PI], [x2, y2, angle]]) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 11 * Math.cos(direction - .45), y - 11 * Math.sin(direction - .45));
    ctx.lineTo(x - 11 * Math.cos(direction + .45), y - 11 * Math.sin(direction + .45));
    ctx.closePath();
    ctx.fill();
  }
  if (label) {
    const [mx, my] = [(x1 + x2) / 2, (y1 + y2) / 2];
    ctx.font = '800 12px Arial, "Noto Sans TC", sans-serif';
    const width = ctx.measureText(label).width + 14;
    ctx.fillStyle = "#fff";
    ctx.fillRect(mx - width / 2, my - 9, width, 18);
    ctx.strokeRect(mx - width / 2, my - 9, width, 18);
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, mx, my);
  }
  ctx.restore();
}

async function renderExportWeek(weekStart) {
  const days = boardDays();
  const periods = availablePeriods();
  const width = 2200;
  const left = 105;
  const top = 170;
  const colWidth = Math.floor((width - left - 30) / Math.max(days.length, 1));
  const overlays = exportOverlayMap(weekStart);
  const maxOverlayCount = Math.max(1, ...[...overlays.values()].map((items) => items.length));
  const rowHeight = Math.max(142, 58 + maxOverlayCount * 48);
  const height = top + 48 + periods.length * rowHeight + 45;
  const scale = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#fffdf8";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#173b4a";
  ctx.font = "800 34px Arial, \"Noto Sans TC\", sans-serif";
  ctx.fillText(`${currentTeacher()?.name ?? "教師"}｜週課表`, 35, 48);
  ctx.font = "500 20px Arial, \"Noto Sans TC\", sans-serif";
  ctx.fillText(`${formatDate(weekStart)} · 產生時間 ${formatTime(new Date().toISOString())}`, 35, 83);
  const legendColors = exportStatusColors();
  ctx.fillStyle = legendColors.pending; ctx.fillRect(35, 108, 22, 22); ctx.fillStyle = "#173b4a"; ctx.fillText("待處理", 65, 126);
  ctx.fillStyle = legendColors.confirming; ctx.fillRect(175, 108, 22, 22); ctx.fillStyle = "#173b4a"; ctx.fillText("待確認", 205, 126);
  ctx.fillStyle = legendColors.confirmed; ctx.fillRect(335, 108, 22, 22); ctx.fillStyle = "#173b4a"; ctx.fillText("已處理", 365, 126);
  const gridTop = top;
  ctx.strokeStyle = "#b8cbd1";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#e6eff2";
  ctx.fillRect(0, gridTop, width, 48);
  ctx.fillStyle = "#173b4a";
  ctx.font = "800 20px Arial, \"Noto Sans TC\", sans-serif";
  ctx.fillText("節次", 30, gridTop + 31);
  days.forEach((day, index) => {
    const x = left + index * colWidth;
    ctx.textAlign = "center";
    ctx.fillText(`${DAY_LABELS[day]} ${shortDate(weekDateForDay(weekStart, day))}`, x + colWidth / 2, gridTop + 31);
  });
  periods.forEach((period, row) => {
    const y = gridTop + 48 + row * rowHeight;
    ctx.fillStyle = "#f5f8f8";
    ctx.fillRect(0, y, left, rowHeight);
    ctx.fillStyle = "#173b4a";
    ctx.font = "800 20px Arial, \"Noto Sans TC\", sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`第 ${period} 節`, left / 2, y + rowHeight / 2);
    days.forEach((day, column) => {
      const x = left + column * colWidth;
      const date = weekDateForDay(weekStart, day);
      const lesson = lessonsAt(state.model, state.currentTeacherCode, day, period, date, weekInfoForDate(state.model, date)?.weekType || "")[0];
      const task = state.tasks.find((item) => item.date === date && item.lesson.period === period);
      const status = exportStatusForTask(task);
      ctx.fillStyle = status.fill;
      ctx.fillRect(x, y, colWidth, rowHeight);
      ctx.strokeStyle = "#b8cbd1";
      ctx.strokeRect(x, y, colWidth, rowHeight);
      // 同一堂課已經畫成調課色塊就不再畫底字，避免文字疊在一起。
      const shownInOverlay = (overlays.get(`${day}|${period}`) ?? []).some((overlay) => overlay.date === date && overlay.lesson?.id === lesson?.id);
      if (lesson && !shownInOverlay) exportDrawLines(ctx, lessonDisplay(lesson), x + colWidth / 2, y + 38, colWidth - 18, 26, "#173b4a", "600");
      if (task && status.label) {
        ctx.fillStyle = "#173b4a";
        ctx.font = "800 17px Arial, \"Noto Sans TC\", sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(`#${taskDisplayNumber(task.id)} ${status.label}`, x + 10, y + rowHeight - 18);
      }
       const cellOverlays = sortDatedOverlays(overlays.get(`${day}|${period}`) ?? []);
      cellOverlays.forEach((overlay, overlayIndex) => {
        const boxY = y + 7 + overlayIndex * 43;
        ctx.fillStyle = overlay.color;
        ctx.globalAlpha = .82;
        ctx.fillRect(x + 8, boxY, colWidth - 16, 37);
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#173b4a";
        ctx.font = "700 15px Arial, \"Noto Sans TC\", sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(`${shortDate(overlay.date)}｜${overlay.label}`, x + 14, boxY + 17);
        ctx.font = "500 13px Arial, \"Noto Sans TC\", sans-serif";
        ctx.fillText(lessonDisplay(overlay.lesson).join("／"), x + 14, boxY + 32);
      });
    });
  });
  ctx.fillStyle = "#5e737b";
  ctx.font = "500 15px Arial, \"Noto Sans TC\", sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(`${SCHOOL_CONFIG.siteTitle} · 乾淨週課表輸出`, 35, height - 17);
  // 多角調：從原課務格畫雙箭頭到各層（對方那堂不在這一週就不畫）。
  const cellCenter = (lesson) => {
    const column = days.indexOf(lesson?.day);
    const row = periods.indexOf(lesson?.period);
    return column < 0 || row < 0 ? null : [left + column * colWidth + colWidth / 2, gridTop + 48 + row * rowHeight + rowHeight / 2];
  };
  officeRecords().filter(({ candidate, task }) => candidate.type === "多角調" && weekStartForDate(task.date) === weekStart).forEach(({ task, candidate }) => {
    const start = cellCenter(task.lesson);
    multiChainMoves(candidate, task.date).forEach(({ layer, back }) => {
      const end = cellCenter(back.lesson);
      if (!start || !end || (back.date && weekStartForDate(back.date) !== weekStart)) return;
      canvasDoubleArrow(ctx, start, end, { color: "#003153", label: `${taskDisplayNumber(task.id)}-${layer}` });
    });
  });
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("無法產生 PNG 圖片")), "image/png"));
}

// 詢問圖：目前畫面上別位老師的週課表（含我的課程與回補方案的日期）原樣畫成 PNG。
// 逐一讀取畫面元素的位置、底色與文字樣式來畫，所以畫面上看到什麼，圖片就是什麼。
async function renderAskImage(title = "") {
  const board = $("weeklyBoard");
  board.scrollLeft = 0; // 手機等窄畫面課表可左右捲動：捲回最左，圖片畫整張（含捲動才看得到的星期）
  const scale = 2;
  const pad = 24;
  const titleHeight = 64;
  const origin = board.getBoundingClientRect();
  const canvas = document.createElement("canvas");
  const boardWidth = Math.max(board.scrollWidth, origin.width);
  canvas.width = Math.ceil((boardWidth + pad * 2) * scale);
  canvas.height = Math.ceil((origin.height + pad * 2 + titleHeight) * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#fffdf8";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const askedCode = state.officeTeacher || state.boardTeacherCode;
  const teacherName = getTeacherName(askedCode);
  const week = weekInfoForDate(state.model, state.activeWeekStart);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#173b4a";
  ctx.font = "800 22px \"Noto Sans TC\", \"Microsoft JhengHei\", sans-serif";
  ctx.fillText(title || (state.officeTeacher ? `與 ${teacherName} 的所有調課（詢問用）` : `${teacherName} 的週課表（詢問用）`), pad, pad + 14);
  ctx.font = "500 13px \"Noto Sans TC\", \"Microsoft JhengHei\", sans-serif";
  ctx.fillStyle = "#5a6b75";
  ctx.fillText(`${week?.weekNumber ? `第 ${week.weekNumber} 週　` : ""}${shortDate(state.activeWeekStart)}–${shortDate(addDays(state.activeWeekStart, 4))}　產生時間 ${formatTime(new Date().toISOString())}`, pad, pad + 42);
  const left = pad - origin.left;
  const top = pad + titleHeight - origin.top;
  const transparent = (color) => !color || color === "transparent" || /rgba\(.*,\s*0\)$/.test(color);
  // 先畫底色與格線（依 DOM 順序，父層在前、子層在後）。
  const onTop = ".task-number, .cell-tag, .chain-layer-tag";
  const elements = [...board.querySelectorAll("*")].sort((a, b) => a.matches(onTop) - b.matches(onTop));
  for (const element of elements) {
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, rect.width / 2, rect.height / 2);
    if (!transparent(style.backgroundColor)) {
      ctx.fillStyle = style.backgroundColor;
      ctx.beginPath();
      ctx.roundRect(rect.left + left, rect.top + top, rect.width, rect.height, radius);
      ctx.fill();
    }
    const boxed = ["Top", "Right", "Bottom", "Left"].every((side) => parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== "none");
    if (parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== "none" && !transparent(style.borderTopColor)) {
      ctx.save();
      ctx.strokeStyle = style.borderTopColor;
      ctx.lineWidth = parseFloat(style.borderTopWidth);
      ctx.setLineDash(style.borderTopStyle === "dashed" ? [5, 3] : []);
      ctx.beginPath();
      if (boxed) ctx.roundRect(rect.left + left, rect.top + top, rect.width, rect.height, radius);
      else {
        ctx.moveTo(rect.left + left, rect.top + top);
        ctx.lineTo(rect.right + left, rect.top + top);
      }
      ctx.stroke();
      ctx.restore();
    }
    if (element.classList.contains("board-cell") || element.classList.contains("board-head")) {
      ctx.strokeStyle = "#d7e0e4";
      ctx.lineWidth = 1;
      ctx.strokeRect(rect.left + left + 0.5, rect.top + top + 0.5, rect.width - 1, rect.height - 1);
    }
  }
  // 全局視角「我要處理的課務」藍框（畫面上用偽元素畫，圖片要另外畫）；待確認用虛線。
  for (const cell of board.querySelectorAll(".office-source")) {
    const rect = cell.getBoundingClientRect();
    ctx.save();
    ctx.strokeStyle = "#2f6fdb";
    ctx.lineWidth = 2;
    ctx.setLineDash(cell.classList.contains("office-confirming") ? [6, 4] : []);
    ctx.strokeRect(rect.left + left + 1, rect.top + top + 1, rect.width - 2, rect.height - 2);
    ctx.restore();
  }
  // 全局視角的配對連線（虛線）。
  ctx.save();
  ctx.setLineDash([7, 5]);
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  for (const line of board.querySelectorAll(".office-links line")) {
    ctx.strokeStyle = line.getAttribute("stroke") || "#5a6b75";
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.moveTo(Number(line.getAttribute("x1")) + pad, Number(line.getAttribute("y1")) + pad + titleHeight);
    ctx.lineTo(Number(line.getAttribute("x2")) + pad, Number(line.getAttribute("y2")) + pad + titleHeight);
    ctx.stroke();
  }
  ctx.restore();
  // 再畫文字：逐一處理畫面上的每一段文字節點（含「週二」這種和小字並排在同一個元素裡的），
  // 用它所在元素的字型與顏色，位置取自文字本身的範圍；太長就換行。
  ctx.textBaseline = "alphabetic";
  const walker = document.createTreeWalker(board, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const element = node.parentElement;
    if (!element || element.closest("svg") || element.tagName === "INPUT" || element.tagName === "SCRIPT" || element.tagName === "STYLE") continue;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const size = parseFloat(style.fontSize);
    const lineHeight = Number.isFinite(parseFloat(style.lineHeight)) ? parseFloat(style.lineHeight) : size * 1.3;
    ctx.font = `${style.fontWeight} ${size}px ${style.fontFamily}`;
    ctx.fillStyle = style.color;
    const centered = style.textAlign === "center" || Boolean(element.closest(".board-head, .period-head, .board-cell"));
    const lines = [];
    let current = "";
    for (const char of text) {
      if (current && ctx.measureText(current + char).width > rect.width + 1) { lines.push(current); current = char; } else current += char;
    }
    lines.push(current);
    const blockTop = rect.top + top + (rect.height - lines.length * lineHeight) / 2;
    ctx.textAlign = centered ? "center" : "left";
    const x = centered ? rect.left + left + rect.width / 2 : rect.left + left;
    lines.forEach((line, index) => ctx.fillText(line, x, blockTop + index * lineHeight + lineHeight / 2 + size * 0.35));
  }
  ctx.fillStyle = "#5e737b";
  ctx.font = "500 12px \"Noto Sans TC\", \"Microsoft JhengHei\", sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`${SCHOOL_CONFIG.siteTitle}`, pad, pad + titleHeight + origin.height + 12);
  // 多角調的雙箭頭畫在文字上面，標籤才看得到。
  for (const line of board.querySelectorAll(".chain-arrows line")) {
    const point = (axisX, axisY) => [Number(line.getAttribute(axisX)) - board.scrollLeft + pad, Number(line.getAttribute(axisY)) - board.scrollTop + pad + titleHeight];
    canvasDoubleArrow(ctx, point("x1", "y1"), point("x2", "y2"), { color: line.getAttribute("stroke") || "#003153", label: line.dataset.label, dashed: line.hasAttribute("stroke-dasharray") });
  }
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("無法產生 PNG 圖片"))), "image/png"));
}

async function downloadAskImage() {
  try {
    const blob = await renderAskImage();
    const task = activeTask();
    const stamp = (task?.date || state.activeWeekStart || "").slice(5).replace("-", "");
    reportDownload(await downloadBlob(blob, `${getTeacherName(state.officeTeacher || state.boardTeacherCode)}_${state.officeTeacher ? "所有調課" : "詢問"}_${stamp}.png`), "已下載詢問圖。");
  } catch (error) {
    $("dataStatus").textContent = `下載圖片失敗：${error.message}`;
  }
}

// 下載檔案。嵌在 claude.ai 裡的成品不能直接下載，要透過 downloads 能力請使用者確認後存檔；
// 在其他環境（本機、自己的網站）沒有這個能力，就直接下載。回傳 { ok, declined, message }。
async function downloadBlob(blob, filename) {
  let downloads = null;
  try { downloads = await window.claude?.use?.("downloads"); } catch { downloads = null; }
  if (downloads) {
    try {
      await downloads.save({ filename, data: blob });
      return { ok: true };
    } catch (error) {
      return { ok: false, declined: error?.code === "declined", message: error?.message ?? "" };
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { ok: true };
}

// 下載結果回報：成功寫成功訊息；使用者按取消就說已取消；其他失敗寫原因。
function reportDownload(result, okText) {
  $("dataStatus").textContent = result.ok ? okText : result.declined ? "已取消下載。" : `下載失敗：${result.message || "此環境無法下載檔案"}`;
}

// 下載「畫面上看到的那一種」：全局視角就畫全局視角（含待確認與調入的課），否則畫我的週課表。
async function renderViewWeek(weekStart) {
  if (!state.officeView) return { blob: await renderExportWeek(weekStart), name: exportWeekFileName(weekStart) };
  if (state.activeWeekStart !== weekStart) {
    state.activeWeekStart = weekStart;
    renderAll();
  }
  const kind = state.officeTeacher ? `與${getTeacherName(state.officeTeacher)}的調課` : "全局視角";
  const blob = await renderAskImage(state.officeTeacher ? "" : `${currentTeacher()?.name ?? "教師"}｜全局視角（調代課一覽）`);
  return { blob, name: exportWeekFileName(weekStart).replace("週課表", kind) };
}

// 打包：我的週課表（含補課排到範圍外的那幾週）＋全局視角（有調代課時），不管現在停在哪個畫面都一樣。
async function downloadAllWeekImages() {
  const teacher = currentTeacher()?.name ?? "教師";
  const makeup = officeRecords().flatMap(({ task, candidate }) => [
    task.date,
    ...officePlanDates(candidate, task),
    ...(candidate.type === "多角調" ? multiChainMoves(candidate, task.date).map((move) => move.back.date) : []),
    candidate.reciprocal?.date,
  ]).filter(Boolean).map(weekStartForDate);
  const files = [];
  const add = async (blob, name) => files.push({ name, bytes: new Uint8Array(await blob.arrayBuffer()) });
  for (const weekStart of [...new Set([...weekStarts(), ...makeup])].sort()) await add(await renderExportWeek(weekStart), exportWeekFileName(weekStart));
  if (hasOfficeContent()) {
    // 全局視角要畫面上的版面才畫得出來：暫時切過去，畫完還原。
    const keys = ["officeView", "officeTeacher", "activeTaskId", "activeWeekStart", "boardTeacherCode"];
    const before = Object.fromEntries(keys.map((key) => [key, state[key]]));
    Object.assign(state, { officeView: true, officeTeacher: "", activeTaskId: "", boardTeacherCode: state.currentTeacherCode });
    try {
      renderAll();
      for (const weekStart of officeWeekStarts(officeOverlays().overlays)) {
        const { blob, name } = await renderViewWeek(weekStart);
        await add(blob, name);
      }
    } finally {
      Object.assign(state, before);
      renderAll();
    }
  }
  reportDownload(await downloadBlob(createZip(files), `${teacher}_週課表與全局視角.zip`), "已下載全部週圖。");
}

function renderOfficeDetails(records) {
  const chains = records.filter(({ candidate }) => candidate.type === "多角調" && multiChainLayers(candidate).length);
  if (!chains.length) return "";
  const when = ({ lesson, date }) => `${date ? `${officeDateText(date)}(${dateToDay(date)})` : ""}${lesson?.period ?? ""}`;
  const moveText = (move) => `${escapeHtml(when(move))} ${displayLines(move.lesson).join("／")} 改由 ${escapeHtml(move.takenBy)} 上`;
  return `<section class="office-details-card"><h3>多角調協助流程</h3>${chains.map(({ task, candidate, pairClass }) => `
    <details class="office-chain ${escapeHtml(pairClass)}" open>
      <summary><strong>${escapeHtml(formatDate(task.date))} 第 ${task.lesson.period} 節</strong><span>${escapeHtml(candidate.teacher.name)} · ${escapeHtml(candidate.type)}</span></summary>
      <ol>${multiChainMoves(candidate, task.date).map(({ layer, leg, out, back }) => `<li><span class="office-step-number">${layer}</span><span><strong>#${escapeHtml(taskDisplayNumber(task.id))}-${layer} ${escapeHtml(leg.fromTeacherName ?? "")} ↔ ${escapeHtml(leg.toTeacherName ?? "")}</strong>：${moveText(out)}；${moveText(back)}</span></li>`).join("")}</ol>
    </details>`).join("")}</section>`;
}

// ===== 全局視角：給負責課務調動的人看的週課表 =====
// 在我的週課表上，用同一個底色標出互調的兩堂課：原課務格子、以及我回補（調入）的空堂格子（日期＋班級／課名／教師）。
// 每一組調課用不同顏色；代課用灰色系、互代用淺灰色系。同時檢查回補的時段有沒有衝堂。
// 方案回補那一堂已選的日期：正在選的（還沒存）優先，其次是已存的。
function reciprocalPlanDates(candidate, task) {
  const index = candidate.type === "多角調" ? multiReciprocalLegIndex(candidate) : 0;
  const saved = candidate.plannedSegmentDates?.find((segment) => segment?.index === index)?.dates ?? [];
  const liveSegment = candidatePlanningSegments(candidate, task).find((segment) => segment.index === index);
  const live = liveSegment ? [...(state.candidatePlanDates.get(liveSegment.key) ?? [])] : [];
  // 多角調的 plannedDates 混有別層的日期，第 1 層還沒定時不可拿來頂替。
  return (live.length ? live : saved.length || candidate.type === "多角調" ? saved : (candidate.plannedDates ?? [])).filter(Boolean);
}

// 這個方案是否牽涉到某位老師（調課／互代的對象、代課老師、多角調鏈上的任何一位）。
function candidateInvolvesTeacher(candidate, teacherCode) {
  if (!teacherCode) return true;
  return candidate.teacher?.code === teacherCode
    || candidate.assignedTeacher?.code === teacherCode
    || (candidate.teacherCodes ?? []).includes(teacherCode)
    || (candidate.legs ?? candidate.chain ?? []).some((step) => step.fromTeacherCode === teacherCode || step.toTeacherCode === teacherCode || step.teacherCode === teacherCode);
}

// 全局視角目前要看的已確認紀錄（可限定只看和某位老師的調課）。
function officeViewRecords() {
  return officeRecords().filter(({ candidate }) => candidateInvolvesTeacher(candidate, state.officeTeacher));
}

function officeOverlays() {
  const overlays = new Map();
  const dates = new Set();
  const counters = { swap: 0, mutual: 0, multi: 0 };
  const pairClassFor = (candidate) => (candidate.type === "代課" || candidate.schoolAssignment ? "office-substitute"
    : candidate.type === "互代" ? `office-mutual-${counters.mutual++ % 4}`
    : candidate.type === "多角調" ? `office-multi-${counters.multi++ % 4}`
    : `office-swap-${counters.swap++ % 8}`);
  const add = (date, period, item) => {
    if (!date || !period) return;
    const day = dateToDay(date);
    const key = `${day}|${period}`;
    overlays.set(key, [...(overlays.get(key) ?? []), { ...item, date, day, period }]);
    if (item.kind !== "incoming") dates.add(date);
  };
  const entries = [];
  for (const { task, candidate } of officeViewRecords()) {
    const substitute = candidate.type === "代課" || candidate.schoolAssignment;
    const pairClass = pairClassFor(candidate);
    const who = candidate.schoolAssignment ? "學校排代" : (candidate.assignedTeacher?.name ?? candidate.teacher?.name ?? "");
    const label = candidate.schoolAssignment ? "學校排代" : candidate.type === "代課" ? `代課：${who}` : `${candidate.type}：${candidate.teacher?.name ?? ""}`;
    const moves = candidate.type === "多角調" ? multiChainMoves(candidate, task.date) : [];
    add(task.date, task.lesson.period, { kind: "source", pairClass, label, labelText: substitute ? who : label, typeTag: candidateTypeTag(candidate), lesson: task.lesson, taskId: task.id, takenBy: moves[0]?.out.takenBy ?? "" });
    const incomingDates = candidate.reciprocal && !substitute
      ? (candidate.reciprocal.date ? [candidate.reciprocal.date] : officePlanDates(candidate, task))
      : [];
    // 多角調整條鏈用同一個顏色，依層標 #5-1、#5-2…；第 2 層以後是別的老師之間互調，不算我的衝堂。
    const multi = candidate.type === "多角調";
    const number = taskDisplayNumber(task.id);
    for (const date of incomingDates) add(date, candidate.reciprocal.period, { kind: "incoming", pairClass, label, lesson: candidate.reciprocal, taskId: task.id, sourceDate: task.date, layerTag: multi ? `${number}-1` : "", takenBy: moves[0]?.back.takenBy ?? "" });
    moves.slice(1).forEach(({ layer, out, back }) => {
      const common = { kind: "incoming", pairClass, label, taskId: task.id, sourceDate: task.date, layerTag: `${number}-${layer}`, chainOther: true };
      add(out.date, out.lesson?.period, { ...common, lesson: out.lesson, takenBy: out.takenBy }); // 被釋放的那堂，和原課務同一格
      add(back.date || weekDateForDay(weekStartForDate(task.date), back.lesson?.day), back.lesson?.period, { ...common, lesson: back.lesson, takenBy: back.takenBy });
    });
    entries.push({ task, candidate, pairClass, label, incomingDates });
  }
  // 待確認方案的預計調課：顏色與已確認的調課相同，只用虛線框表示「待確認」。每個待選方案各一種顏色；
  // 只有一個待選方案時，原課務也用同一個顏色，成對看得出來。回補日期選好才放得進去，還沒選的只列在清單。
  const tentativePair = new Map();
  const tentativeIncoming = [];
  for (const proposal of state.proposals) {
    if (proposal.status !== "confirming") continue;
    const task = taskFromProposal(proposal);
    if (!task || task.lesson.teacherCode !== state.currentTeacherCode) continue;
    const candidates = proposalCandidates(proposal).filter((candidate) => candidateInvolvesTeacher(candidate, state.officeTeacher));
    candidates.forEach((candidate) => {
      const substitute = candidate.type === "代課" || candidate.schoolAssignment;
      const pairClass = pairClassFor(candidate);
      if (candidates.length === 1) tentativePair.set(task.id, pairClass);
      const who = candidate.schoolAssignment ? "學校排代" : (candidate.assignedTeacher?.name ?? candidate.teacher?.name ?? "");
      const label = candidate.schoolAssignment ? "學校排代" : candidate.type === "代課" ? `代課：${who}` : `${candidate.type}：${candidate.teacher?.name ?? ""}`;
      const incomingDates = candidate.reciprocal && !substitute
        ? (candidate.reciprocal.date ? [candidate.reciprocal.date] : reciprocalPlanDates(candidate, task))
        : [];
      tentativeIncoming.push({ task, candidate, pairClass, label, incomingDates, substitute });
    });
  }
  // 待處理（尚未送出或已退回）的課務：白底；待確認：依預計調課上色並加虛線框，寫出詢問對象。兩者都加編號與藍框。
  for (const task of getTasks()) {
    const proposal = getTaskProposal(task.id);
    if (proposal?.status === "confirmed") continue;
    if (state.officeTeacher && !(proposal?.status === "confirming" && proposalCandidates(proposal).some((candidate) => candidateInvolvesTeacher(candidate, state.officeTeacher)))) continue;
    if (proposal?.status === "confirming") {
      const status = statusForTask(task.id);
      add(task.date, task.lesson.period, { kind: "confirming", pairClass: tentativePair.get(task.id) ?? "", label: status.label, labelText: status.cellLabel, typeTag: status.typeTag, lesson: task.lesson, taskId: task.id });
      continue;
    }
    add(task.date, task.lesson.period, { kind: "pending", pairClass: "", lesson: task.lesson, taskId: task.id });
  }
  for (const { task, candidate, pairClass, label, incomingDates, substitute } of tentativeIncoming) {
    for (const date of incomingDates) add(date, candidate.reciprocal.period, { kind: "incoming", pairClass, tentative: true, label, lesson: candidate.reciprocal, taskId: task.id, sourceDate: task.date });
    entries.push({ task, candidate, pairClass, label, incomingDates, tentative: true, needDate: Boolean(candidate.reciprocal) && !substitute && !incomingDates.length });
  }
  return { overlays, dates, entries };
}

// 全局視角一組調課放在同一週：調入的課（可能是別週的日期）顯示在原課務那一週，格子上寫它真正的日期。
function officeItemWeek(item) {
  return weekStartForDate(item.kind === "incoming" ? (item.sourceDate ?? item.date) : item.date);
}

function officeWeekStarts(overlays) {
  const weeks = new Set(weekStarts());
  for (const items of overlays.values()) for (const item of items) weeks.add(officeItemWeek(item));
  return [...weeks].filter(Boolean).sort();
}

// 全局視角：把同一組調課的原課務格與調入格連起來（各取最接近的角，50% 透明虛線）。同一週內才有連線，跨週的由日期標示。
// 配對底色是淺色，直接拿來畫線太淡：保留色相，把亮度壓到 40%、飽和度拉到至少 55%，線才看得清楚。
function deepenColor(rgb) {
  const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  if (!match) return "#5a6b75";
  const [r, g, b] = [match[1], match[2], match[3]].map((value) => Number(value) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let hue = 0;
  if (delta) hue = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  hue = Math.round(((hue * 60) + 360) % 360);
  const lightness = (max + min) / 2;
  const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
  // 灰色系（代課）沒有色相，直接用深灰。
  if (saturation < 0.08) return "hsl(205 12% 38%)";
  return `hsl(${hue} ${Math.max(55, Math.round(saturation * 100))}% 40%)`;
}

let officeLinkObserver = null;
let officeLegendDefault = null;
function drawOfficeLinks(board) {
  board.querySelector(".office-links")?.remove();
  if (!colorBlindOn()) return; // 配對連線是給色盲模式用的輔助線：平常靠同色成對，不畫線
  const sources = new Map([...board.querySelectorAll("[data-link-source]")].map((element) => [element.dataset.linkSource, element]));
  const lines = [];
  // 多角調的層另外畫雙箭頭（drawChainArrows），這裡不重複連線。
  for (const target of board.querySelectorAll("[data-link-target]:not([data-chain-tag])")) {
    const source = sources.get(target.dataset.linkTarget);
    if (!source) continue;
    // 同一格有多層時連到該層，否則連到整格。
    const ends = linkEnds(board, source, target.closest(".office-layer") ? target : target.closest(".office-cell"));
    if (!ends) continue;
    // 線的顏色＝該配對的底色（調入格的底色）。
    const fill = getComputedStyle(target).backgroundColor;
    const color = /rgba\(.*,\s*0\)$|transparent/.test(fill) ? getComputedStyle(source).backgroundColor : fill;
    lines.push({ ...ends, color: deepenColor(color) });
  }
  if (lines.length) {
    const svg = `<svg class="office-links" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">${lines.map(({ a, b, color }) => `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${color}"/>`).join("")}</svg>`;
    board.insertAdjacentHTML("beforeend", svg);
  }
  if (!officeLinkObserver && typeof ResizeObserver === "function") {
    officeLinkObserver = new ResizeObserver(() => { if (state.officeView) drawOfficeLinks(board); });
    officeLinkObserver.observe(board);
  }
}

// 兩個元素之間連線的端點（週課表座標）：同一列或同一欄時從朝向對方那條邊的中點連（往內縮 8px）；
// 不同列也不同欄時取兩者內縮後最接近的角。兩者在同一格則不連。
function linkEnds(board, source, target) {
  const sCell = source?.closest(".board-cell");
  const tCell = target?.closest(".board-cell");
  if (!sCell || !tCell || sCell === tCell) return null;
  const origin = board.getBoundingClientRect();
  const toBoard = ([x, y]) => [x - origin.left + board.scrollLeft, y - origin.top + board.scrollTop];
  const inset = 8;
  const s = source.getBoundingClientRect();
  const t = target.getBoundingClientRect();
  const midY = (rect) => rect.top + rect.height / 2;
  const midX = (rect) => rect.left + rect.width / 2;
  const sameRow = Math.abs(sCell.getBoundingClientRect().top - tCell.getBoundingClientRect().top) < 2;
  const sameCol = Math.abs(sCell.getBoundingClientRect().left - tCell.getBoundingClientRect().left) < 2;
  if (sameRow) return s.left < t.left ? { a: toBoard([s.right - inset, midY(s)]), b: toBoard([t.left + inset, midY(t)]) } : { a: toBoard([s.left + inset, midY(s)]), b: toBoard([t.right - inset, midY(t)]) };
  if (sameCol) return s.top < t.top ? { a: toBoard([midX(s), s.bottom - inset]), b: toBoard([midX(t), t.top + inset]) } : { a: toBoard([midX(s), s.top + inset]), b: toBoard([midX(t), t.bottom - inset]) };
  const corners = (rect) => [[rect.left + inset, rect.top + inset], [rect.right - inset, rect.top + inset], [rect.left + inset, rect.bottom - inset], [rect.right - inset, rect.bottom - inset]].map(toBoard);
  let best = null;
  for (const a of corners(s)) for (const b of corners(t)) {
    const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (!best || distance < best.distance) best = { distance, a, b };
  }
  return best;
}

// 建鏈時正在預覽的候選（只影響箭頭，不存檔）。
let chainPreviewKey = "";
function canHoverPreview() {
  return typeof matchMedia !== "function" || matchMedia("(hover: hover)").matches;
}
function previewChainOption(key) {
  if (chainPreviewKey === key) return;
  chainPreviewKey = key;
  const board = $("weeklyBoard");
  if (board) drawChainArrows(board);
}

// 多角調的雙箭頭（每一堂調課是兩格對調，兩端都有箭頭，中間寫標籤）：
// - 我的週課表、黃色待確認或已確認：從起點固定畫到每一層；詢問中間某位老師時，他要答應的兩堂標 1（先空出來）、2（再上課）。
// - 全局視角：已確認的整條鏈從原課務畫到每一層，標 5-1、5-2…，顏色同那條鏈的底色。
function drawChainArrows(board) {
  board.querySelector(".chain-arrows")?.remove();
  const arrows = [];
  if (state.officeView) {
    const sources = new Map([...board.querySelectorAll("[data-link-source]")].map((element) => [element.dataset.linkSource, element]));
    for (const target of board.querySelectorAll("[data-chain-tag]")) {
      const source = sources.get(target.dataset.linkTarget);
      const ends = source && linkEnds(board, source, target.closest(".office-layer") ? target : target.closest(".office-cell"));
      const fill = getComputedStyle(target).backgroundColor;
      const color = /rgba\(.*,\s*0\)$|transparent/.test(fill) ? getComputedStyle(target.closest(".office-cell")).backgroundColor : fill;
      if (ends) arrows.push({ ...ends, label: target.dataset.chainTag, color: deepenColor(color) });
    }
  } else if (chainAskModel()) {
    const ask = chainAskModel();
    const accent = getComputedStyle(board).getPropertyValue("--accent").trim() || "#003153";
    const start = board.querySelector('[data-chain-ask="start"]');
    for (const item of board.querySelectorAll('[data-chain-ask="1"], [data-chain-ask="2"]')) {
      const ends = linkEnds(board, start, item);
      if (ends) arrows.push({ ...ends, label: ask.last ? "" : item.dataset.chainAsk, color: accent });
    }
  } else if (multiBuild()) {
    // 建鏈（標籤與確認時一致：1＝先空出這一節、2＝空出後改上的課）：上一層已談定的對調畫灰色虛線標 2；已勾選或正在預覽（滑鼠移過、鍵盤選到、手機點第一下）的候選畫深藍。
    const build = multiBuild();
    const start = board.querySelector(".multi-blocked");
    const ends = linkEnds(board, start, board.querySelector(".chain-settled"));
    if (ends) arrows.push({ ...ends, label: "2", color: "#8a96a3", dashed: true });
    const color = getComputedStyle(board).getPropertyValue("--accent").trim() || "#003153";
    const shown = new Set([...build.picks, chainPreviewKey].filter(Boolean));
    for (const option of board.querySelectorAll(".multi-build-option")) {
      if (!shown.has(option.dataset.multiNode ?? option.dataset.multiFinal)) continue;
      const optionEnds = linkEnds(board, start, option);
      if (optionEnds) arrows.push({ ...optionEnds, label: "1", color });
    }
  } else {
    const task = activeTask();
    const proposal = task ? getTaskProposal(task.id) : null;
    if (!proposal || !["confirming", "confirmed"].includes(proposal.status) || !isMultiProposal(proposal)) return;
    const progress = chainProgressOf(proposal);
    const asking = progress.current > 0;
    const start = board.querySelector(`[data-task-id="${CSS.escape(task.id)}"]`);
    const accent = getComputedStyle(board).getPropertyValue("--accent").trim() || "#003153";
    // 選日期時：正在選（或下一個要選）的那一層深藍，其餘弱化。
    const datePick = proposal.status === "confirming" && !asking && progress.allAgreed ? proposalCandidates(proposal)[progress.pickIndex] : null;
    const dateSegment = datePick && candidatePlanningSegments(datePick, task).find((segment) => !segmentSettled(datePick, task, segment));
    const dateFocus = state.chainDateLeg || (dateSegment ? legSignature(dateSegment.leg) : "");
    // 每一層固定畫箭頭：正在問的深藍（問中間的老師時標 1、2），其餘灰色；已同意實線、還沒問虛線。
    const layerArrows = [...board.querySelectorAll("[data-chain-layer]")].flatMap((item) => {
      const ends = linkEnds(board, start, item);
      if (!ends) return [];
      const layer = Number(item.dataset.chainLayer);
      const current = dateFocus ? item.dataset.chainLeg === dateFocus : asking && (item.dataset.chainLeg === progress.focusKey || (layer === progress.current + 1 && !progress.lastLayer));
      const label = asking && !dateFocus && current && !progress.lastLayer ? (layer === progress.current ? "2" : "1") : "";
      return [{ ...ends, label, current, color: current ? accent : dateFocus ? "#d3dae0" : "#8a96a3", dashed: !current && !progress.agreed.has(item.dataset.chainLeg) }];
    });
    arrows.push(...layerArrows.sort((x, y) => x.current - y.current)); // 正在問的畫在最上面
  }
  if (!arrows.length) return;
  const colors = [...new Set(arrows.map((arrow) => arrow.color))];
  const markers = colors.map((color, index) => `<marker id="chain-arrow-head-${index}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${color}"/></marker>`).join("");
  const body = arrows.map(({ a, b, label, color, dashed }) => {
    const marker = `url(#chain-arrow-head-${colors.indexOf(color)})`;
    const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const width = 10 + [...label].length * 8;
    return `<line data-label="${escapeHtml(label)}" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${color}"${dashed ? ' stroke-dasharray="6 4"' : ""} marker-start="${marker}" marker-end="${marker}"/>${label ? `<rect x="${mx - width / 2}" y="${my - 9}" width="${width}" height="18" rx="9" fill="#fff" stroke="${color}"/><text x="${mx}" y="${my}" fill="${color}">${escapeHtml(label)}</text>` : ""}`;
  }).join("");
  board.insertAdjacentHTML("beforeend", `<svg class="chain-arrows" width="${board.scrollWidth}" height="${board.scrollHeight}" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs>${markers}</defs>${body}</svg>`);
}

function renderOfficeView(board, starts, overlaysAll, entries) {
  const days = boardDays();
  board.className = "weekly-board office-view";
  board.style.setProperty("--board-day-count", String(days.length));
  const weekStart = state.activeWeekStart;
  // 與同日同節既有的課或其他調入重疊，才算衝堂（逐日期檢查，跨週也一起算）。
  const everyItem = [...overlaysAll.values()].flat();
  const movedAway = new Set(everyItem.filter((item) => item.kind === "source").map((item) => `${item.date}|${item.period}`));
  const confirmedIncoming = new Map(); // 日期|節次 → 已確認、佔用這一節的課務
  for (const item of everyItem.filter((entry) => entry.kind === "incoming" && !entry.tentative && !entry.chainOther)) {
    const key = `${item.date}|${item.period}`;
    confirmedIncoming.set(key, [...(confirmedIncoming.get(key) ?? []), item.taskId]);
  }
  // 這一週的事件：只留日期落在本週的項目。
  const overlays = new Map();
  for (const [key, items] of overlaysAll) {
    const inWeek = items.filter((item) => officeItemWeek(item) === weekStart);
    if (inWeek.length) overlays.set(key, inWeek);
  }
  // 標頭寫出本週每一天的日期（和我的週課表一致）；週六欄只有顯示時才有。
  let html = '<div class="board-head">節次</div>';
  const singleTeacher = Boolean(state.officeTeacher);
  // 標頭只在「有調代課處理」（已確認或待確認）的那一天寫日期，其他天留空白等高；調入的課自己在格子上寫日期，避免搞混。
  const taskDates = new Set([...overlays.values()].flat().filter((item) => item.kind === "source" || item.kind === "confirming").map((item) => item.date));
  for (const day of days) html += singleTeacher
    ? `<div class="board-head">${DAY_LABELS[day]}</div>`
    : `<div class="board-head">${DAY_LABELS[day]}${taskDates.has(weekDateForDay(weekStart, day)) ? `<small>${escapeHtml(officeDateText(weekDateForDay(weekStart, day)))}</small>` : '<small class="head-date-empty" aria-hidden="true">&nbsp;</small>'}</div>`;
  const tasksWithIncoming = new Set(everyItem.filter((item) => item.kind === "incoming").map((item) => item.taskId));
  let conflicts = 0;
  const periods = availablePeriods();
  const isSource = (item) => item.kind === "source" || item.kind === "pending" || item.kind === "confirming";
  const sourceAt = (day, period) => (overlays.get(`${day}|${period}`) ?? []).find(isSource);
  for (const [periodIndex, period] of periods.entries()) {
    html += `<div class="board-cell period-head">第 ${period} 節</div>`;
    for (const [dayIndex, day] of days.entries()) {
      const items = overlays.get(`${day}|${period}`) ?? [];
      const source = items.find(isSource);
      const incoming = items.filter((item) => item.kind === "incoming");
      const date = weekDateForDay(weekStart, day);
      const weekType = weekInfoForDate(state.model, date)?.weekType || "";
      // 沒有調代課事件的格子顯示一般課表（同一格有多堂課就全部列出）；有原課務的格子顯示原課。
      const baseTeacher = state.officeTeacher || state.currentTeacherCode;
      const ownAll = lessonsAt(state.model, baseTeacher, day, period, date, weekType);
      // 單一老師視角：底是對方的課；這格若有他要換掉的課（虛線格），就不再重複畫底下同一格的課。
      const own = singleTeacher ? (incoming.length ? [] : ownAll) : source ? [source.lesson, ...ownAll.filter((lesson) => lesson.id !== source.lesson.id)] : ownAll;
      // 第八節校曆沒開課的日子：和主課表一樣弱化並標「未開課」（有調代課事件的格子不弱化）。
      const eighthClosed = period === 8 && !items.length && Boolean(date) && !isEighthPeriodOpen(state.model, date, period);
      let conflict = "";
      if (!singleTeacher) {
        for (const item of incoming) {
          if (item.tentative || item.chainOther) continue; // 待選方案只是預覽；多角調後面幾層不是我上課，都不算我的衝堂
          const key = `${item.date}|${item.period}`;
          const others = (confirmedIncoming.get(key) ?? []).filter((taskId) => taskId !== item.taskId);
          const ownThatDay = lessonsAt(state.model, state.currentTeacherCode, item.day, item.period, item.date, weekInfoForDate(state.model, item.date)?.weekType || "")[0];
          if (others.length) conflict = `與課${[...new Set(others.map((taskId) => taskDisplayNumber(taskId)))].join("、")}衝堂`;
          else if (ownThatDay && !movedAway.has(key)) conflict = "與原有的課衝堂";
          if (conflict) break;
        }
      }
      if (conflict) conflicts += 1;
      // 原課務只有代課才標註代課教師，調課／互代不重複寫處理方式。
      const sourceLabelText = source?.takenBy ? `改由 ${source.takenBy} 上` : source && ((source.kind === "source" && source.pairClass === "office-substitute") || (source.kind === "confirming" && !tasksWithIncoming.has(source.taskId))) ? (source.labelText ?? source.label) : "";
      const sourceLabel = sourceLabelText ? `<span class="office-route-label">${escapeHtml(sourceLabelText)}</span>` : "";
      const sourceType = source ? cellTypeBadge(source.typeTag) : "";
      // 原本要處理的課務：左上角補上課務編號並加藍色外框。
      const sourceNumber = source ? `<span class="task-number">${escapeHtml(taskDisplayNumber(source.taskId))}</span>` : "";
      // 相連的課（上下左右相鄰的原課務，含跨日）的藍框連成一整塊：與相鄰原課務共用的那一邊不畫框線。
      const above = source && periodIndex > 0 ? sourceAt(day, periods[periodIndex - 1]) : null;
      const below = source && periodIndex < periods.length - 1 ? sourceAt(day, periods[periodIndex + 1]) : null;
      const left = source && dayIndex > 0 ? sourceAt(days[dayIndex - 1], period) : null;
      const right = source && dayIndex < days.length - 1 ? sourceAt(days[dayIndex + 1], period) : null;
      const joins = [above ? "join-t" : "", below ? "join-b" : "", left ? "join-l" : "", right ? "join-r" : ""].join(" ");
      // 調入格：日期（換行）班級／課名／教師，不另寫處理方式；待確認的方案加「待確認」。
      const routeHtml = (item) => `<div class="office-route ${escapeHtml(item.pairClass)}${singleTeacher ? " office-away" : ""}" data-link-target="${escapeHtml(item.taskId ?? "")}"${item.layerTag ? ` data-chain-tag="${escapeHtml(item.layerTag)}"` : ""}>${item.layerTag ? chainLayerTag(`#${item.layerTag}`) : ""}<span class="office-date-line">${escapeHtml(officeDateText(item.date))}</span>${renderCellLines(item.lesson)}${item.takenBy ? `<span class="office-route-label">改由 ${escapeHtml(item.takenBy)} 上</span>` : ""}</div>`;
      const sourceDateLine = singleTeacher && source ? `<span class="office-date-line">${escapeHtml(officeDateText(source.date))}</span>` : "";
      // 單一老師視角：我的課（要改成這堂課）自成一層，寫日期；對方本人的課不帶我的日期與標籤。
      const sourceLayerHtml = singleTeacher && source ? `${sourceDateLine}${renderCellLines(source.lesson)}${sourceLabel}` : "";
      const ownHtml = singleTeacher
        ? own.map((lesson) => renderCellLines(lesson))
        : own.map((lesson, index) => `${index === 0 ? sourceDateLine : ""}${renderCellLines(lesson)}${index === 0 ? sourceLabel : ""}`);
      const layerCount = own.length + (sourceLayerHtml ? 1 : 0) + incoming.length;
      // 一格只有一層：維持原本的外觀；同一格有多堂課：每堂各佔一層，上下排開、各自有底色。
      let content;
      if (layerCount > 1) {
        const ownLayers = ownHtml.map((inner, index) => `<div class="office-layer ${!singleTeacher && index === 0 && source ? escapeHtml(source.pairClass ?? "") : ""}">${inner}</div>`);
        const sourceLayers = sourceLayerHtml ? [`<div class="office-layer ${escapeHtml(source.pairClass ?? "")}">${sourceLayerHtml}</div>`] : [];
        const incomingLayers = incoming.map((item) => routeHtml(item).replace('class="office-route', 'class="office-layer office-route'));
        content = [...ownLayers, ...sourceLayers, ...incomingLayers].join("");
      } else {
        content = `${ownHtml.join("")}${sourceLayerHtml}${incoming.map(routeHtml).join("")}`;
      }
      const single = layerCount <= 1 && items.length === 1 ? (items[0].pairClass ?? "") : "";
      const awayCell = singleTeacher && incoming.length && layerCount <= 1 ? "office-away-cell" : "";
      html += `<div ${source ? `data-link-source="${escapeHtml(source.taskId ?? "")}"` : ""} data-office-day="${day}" data-office-period="${period}" class="board-cell office-cell ${single} ${awayCell} ${layerCount > 1 ? "office-cell-multiple" : ""} ${source ? "office-source" : ""} ${source?.kind === "confirming" && !singleTeacher ? "office-confirming" : ""} ${joins} ${conflict ? "office-conflict" : ""}${eighthClosed ? " eighth-closed" : ""}">${sourceNumber}${sourceType}${content}${conflict ? `<span class="office-conflict-note">${escapeHtml(conflict)}</span>` : ""}${eighthClosed ? '<span class="cell-tag cell-tag-closed">未開課</span>' : ""}</div>`;
    }
  }
  board.innerHTML = html;
  drawOfficeLinks(board);
  drawChainArrows(board);
  const details = $("officeDetails");
  if (details) {
    const rows = entries.map(({ task, candidate, pairClass, label, incomingDates, tentative, needDate }) => {
      const from = `${officeDateText(task.date)}(${dateToDay(task.date)})${task.lesson.period}`;
      const lines = displayLines(task.lesson).join(" / ");
      const chainNames = candidate.type === "多角調" ? multiChainLayers(candidate).map((leg) => leg.toTeacherName ?? "").join(" → ") : "";
      const to = chainNames ? `；調課鏈 ${escapeHtml(chainNames)}${tentative ? "（尚未確認）" : "（各層見下方流程）"}` : candidate.reciprocal && incomingDates.length
        ? `；回補 ${escapeHtml(incomingDates.map((date) => `${officeDateText(date)}(${dateToDay(date)})${candidate.reciprocal.period}`).join("、"))} ${displayLines(candidate.reciprocal).join(" / ")}`
        : needDate ? `；回補 ${displayLines(candidate.reciprocal).join(" / ")}（尚未選日期）` : "";
      return `<li class="office-list-row ${escapeHtml(pairClass)}"><strong>${tentative ? "待確認｜" : ""}${escapeHtml(label)}</strong> ${escapeHtml(from)} ${lines}${to}</li>`;
    }).join("");
    details.innerHTML = `<h3 class="office-list-title">全部調代課清單${conflicts ? `<span class="office-conflict-count">本週衝堂 ${conflicts} 處</span>` : '<span class="office-ok">本週沒有衝堂</span>'}</h3>${rows ? `<ul class="office-list">${rows}</ul>` : '<p class="help-copy">目前沒有調代課。請先回到「我的週課表」選擇方案；待確認與已確認的都會顯示在這裡。</p>'}${renderOfficeDetails(officeViewRecords())}`;
    details.hidden = false;
  }
}

// 色盲模式：換成色盲友善的配色，並在格子上加文字標籤（不只靠顏色）。選擇記在這個瀏覽器裡。
function colorBlindOn() {
  return document.documentElement.dataset.cvd === "on";
}
function applyColorBlindMode(on) {
  document.documentElement.dataset.cvd = on ? "on" : "off";
  const button = $("colorBlindButton");
  if (button) {
    button.textContent = `色盲模式：${on ? "開" : "關"}`;
    button.setAttribute("aria-pressed", String(on));
  }
  try { localStorage.setItem("timetable-swap-cvd", on ? "on" : "off"); } catch { /* optional storage */ }
  if (state.model && state.officeView) renderAll(); // 全局視角的連線要跟著開關出現或消失
}
function initColorBlindMode() {
  let saved = "";
  try { saved = localStorage.getItem("timetable-swap-cvd") ?? ""; } catch { /* optional storage */ }
  applyColorBlindMode(saved === "on");
  $("colorBlindButton")?.addEventListener("click", () => applyColorBlindMode(!colorBlindOn()));
}

// 黃色頁面（看被詢問老師的週課表）上的「顯示所有詢問」：用全局視角，只顯示我和這位老師的所有調課。
function showAllAskings() {
  state.officeTeacher = state.boardTeacherCode !== state.currentTeacherCode ? state.boardTeacherCode : "";
  state.officeView = true;
  state.activeTaskId = "";
  state.boardTeacherCode = state.currentTeacherCode;
  state.selectedCandidateKeys.clear();
  renderAll();
}

function toggleOfficeView() {
  state.officeView = !state.officeView;
  if (!state.officeView) state.officeTeacher = "";
  if (state.officeView) {
    state.activeTaskId = "";
    state.boardTeacherCode = state.currentTeacherCode;
    state.selectedCandidateKeys.clear();
    // 已選的回補日期不清掉：待確認方案要靠它畫在全局視角上。
  }
  renderAll();
}

// 全局視角要目前這位教師至少有一堂待確認或已處理的課務才出現；沒有了就自動回到我的週課表。
function hasOfficeContent() {
  return state.proposals.some((proposal) => (proposal.status === "confirmed" || proposal.status === "confirming")
    && taskFromProposal(proposal)?.lesson.teacherCode === state.currentTeacherCode);
}

function renderAll() {
  if (!state.model) return;
  const officeAvailable = hasOfficeContent();
  if (state.officeView && !officeAvailable) state.officeView = false;
  if (!state.officeView) state.officeTeacher = "";
  if ($("officeViewButton")) $("officeViewButton").hidden = !officeAvailable;
  if (!activeTask()) state.boardTeacherCode = state.currentTeacherCode;
  syncModeControls(activeTask() ? getTaskProposal(activeTask().id) : null);
  // 多角調一次只看一個人的週課表：建鏈時看「要釋放空堂」那位老師，其他時候看自己的（整條鏈畫在上面）。
  const build = multiBuild();
  const activeProposal = activeTask() ? getTaskProposal(activeTask().id) : null;
  const askView = chainAskModel();
  if (build) state.boardTeacherCode = build.tree.blockedLesson.teacherCode;
  else if (askView) state.boardTeacherCode = askView.teacherCode;
  else if (activeTask() && (activeProposal ? isMultiProposal(activeProposal) : state.showMulti)) state.boardTeacherCode = state.currentTeacherCode;
  renderChainBar();
  syncExchangeDayFilter();
  renderMultiSummary();
  renderTeacherFilter();
  renderSubstitutePoolControls();
  renderHomeroomSettingsControls();
  // Keep the primary board mounted. Active task candidates are rendered in-place.
  renderWeeklyBoard($("weeklyBoard"), $("weekTabs"));
  const legend = $("officeLegend");
  if (legend) {
    officeLegendDefault ??= legend.innerHTML;
    legend.innerHTML = state.officeView && state.officeTeacher
      ? '<span><i class="legend-dot frame"></i>實框＝我的課（要改成這堂課）</span><span><i class="legend-dot dotted"></i>點線框＝對象老師的課（那堂課會不見）</span><span><i class="legend-dot pair"></i>成對同色＝同一組調課／互代</span>'
      : officeLegendDefault;
  }
  const officeButton = $("officeViewButton");
  if (officeButton) {
    officeButton.textContent = state.officeView ? "返回我的週課表" : "全局視角";
    officeButton.setAttribute("aria-pressed", String(state.officeView));
    officeButton.classList.toggle("office-view-active", state.officeView);
    document.querySelector(".workbench-panel")?.classList.toggle("office-active", state.officeView);
  }
  renderTaskView();
  renderCandidates();
  renderTaskHistory();
  const saveButton = $("saveSelectionButton");
  const taskActions = document.querySelector(".task-actions");
  let discardButton = $("taskDiscardButton");
  if (!discardButton && taskActions) {
    taskActions.insertAdjacentHTML("afterbegin", '<button id="taskDiscardButton" class="button button-secondary" type="button" hidden>放棄</button>');
    discardButton = $("taskDiscardButton");
    discardButton.addEventListener("click", () => removeProposalOption("放棄預計方案"));
  }
  if (!$("stashButton") && taskActions) {
    $("saveSelectionButton").insertAdjacentHTML("beforebegin", '<button id="stashButton" class="button button-secondary" type="button" hidden>暫存</button>');
    $("stashButton").addEventListener("click", stashSelection);
  }
  // 多角調建鏈時換成別的老師課表只是在選下一層，還沒有要問誰：不顯示詢問圖與「顯示所有詢問」（後者會清掉建到一半的鏈）。
  const viewingAsked = Boolean(activeTask() && (state.boardTeacherCode || state.currentTeacherCode) !== state.currentTeacherCode && !multiBuild());
  const askImageButton = $("downloadAskImageButton");
  if (askImageButton) askImageButton.hidden = !(viewingAsked || (state.officeView && state.officeTeacher));
  if ($("showAllAskButton")) $("showAllAskButton").hidden = !viewingAsked || Boolean(chainAskModel());
  if (saveButton) {
    const task = activeTask();
    const proposal = task ? getTaskProposal(task.id) : null;
    saveButton.hidden = !task;
    delete saveButton.dataset.step;
    const chainProgress = proposal?.status === "confirming" && isMultiProposal(proposal) ? chainProgressOf(proposal) : null;
    if (discardButton) {
      discardButton.hidden = !proposal || proposal.status === "confirmed";
      // 多角調：正在問最後一層的某個選項時只放棄那一個，其他時候放棄整條鏈，都不必先選。
      discardButton.disabled = Boolean(!chainProgress && proposal?.status === "confirming" && proposalCandidates(proposal).length > 1 && !state.selectedCandidateKeys.size);
    }
    if (chainProgress) {
      // 黃色多角調：選一位老師詢問 → 確認同意（順序自訂）→ 全部同意後每堂選定唯一日期 → 確認。
      const candidates = proposalCandidates(proposal);
      const pick = candidates[chainProgress.pickIndex];
      const askedName = chainProgress.current ? multiChainLayers(pick)[chainProgress.current - 1]?.toTeacherName ?? "" : "";
      // 倒數第二位有多個最後一層選項時，要先勾出他願意換的。
      const mustChoose = chainProgress.penultimate && candidates.length > 1 && !candidates.some((candidate) => state.selectedCandidateKeys.has(candidateKey(candidate)));
      const ready = chainProgress.current ? !mustChoose : Boolean(pick);
      const needDate = ready && !chainProgress.current && !planDatesComplete(pick, task);
      saveButton.dataset.step = !ready ? "pick" : chainProgress.current ? "layer" : needDate ? "date" : "confirm";
      saveButton.disabled = !ready;
      saveButton.textContent = mustChoose ? "點選願意換的" : chainProgress.current ? `確認 ${askedName} 同意` : !chainProgress.allAgreed ? "選要問的老師" : !pick ? "選最後一層" : needDate ? "選日期" : "確認";
    } else if (!proposal) {
      saveButton.disabled = !state.selectedCandidateKeys.size || hasIncompleteMultiSelection();
      saveButton.textContent = hasIncompleteMultiSelection() ? "請完成多角調鍊" : "確定";
    } else if (proposal.status === "confirmed") {
      saveButton.disabled = false;
      saveButton.textContent = "放棄";
    } else {
      const candidates = proposalCandidates(proposal);
      const selectedProposalCandidates = candidates.filter((candidate) => state.selectedCandidateKeys.has(candidateKey(candidate)));
      const pick = candidates.length === 1 ? candidates[0] : selectedProposalCandidates.length === 1 ? selectedProposalCandidates[0] : null;
      // 待確認：同一顆主按鈕依序指路——有多個待選課程要先「選課」，再「選日期」，最後「確認」。
      const needDate = Boolean(pick) && !planDatesComplete(pick, task);
      saveButton.dataset.step = !pick ? "pick" : needDate ? "date" : "confirm";
      saveButton.disabled = !pick;
      saveButton.textContent = !pick ? "選課" : needDate ? "選日期" : "確認";
    }
  }
  // 目前無法按的按鈕一律先隱藏（含：未選好日期的「確認」、無可放棄項目的「放棄」）。
  document.querySelectorAll(".task-actions .button").forEach((button) => {
    if (button.disabled && button.dataset.step !== "pick") button.hidden = true;
  });
  const stashButton = $("stashButton");
  if (stashButton) {
    const stashTask = activeTask();
    const stashProposal = stashTask ? getTaskProposal(stashTask.id) : null;
    stashButton.hidden = !stashTask || stashProposal?.status === "confirmed" || !hasUnsavedChanges(stashTask, stashProposal);
  }
  // 給老師看的畫面不放操作按鈕，要回確認畫面才能記錄結果。
  if (chainAskModel()) [saveButton, discardButton, stashButton].forEach((button) => { if (button) button.hidden = true; });
  const task = activeTask();
  const intro = document.querySelector(".intro-card");
  const controls = document.querySelector(".controls-panel");
  if (intro) intro.hidden = false;
  if (controls) controls.hidden = false;
  const workbench = document.querySelector(".workbench-panel");
  if (workbench) workbench.hidden = false;
  if ($("activeTitle") && state.officeView) $("activeTitle").textContent = state.officeTeacher ? `全局視角：${getTeacherName(state.officeTeacher)} 的週課表（與我的所有調課）` : "全局視角：調代課一覽";
  else if ($("activeTitle")) $("activeTitle").textContent = task && state.boardTeacherCode !== state.currentTeacherCode
    ? `${getTeacherName(state.boardTeacherCode)} 的週課表`
    : "我的週課表";
  if ($("selectedCount")) {
    $("selectedCount").textContent = state.selectedCandidateKeys.size ? `已選 ${state.selectedCandidateKeys.size} 個方案` : "";
    $("selectedCount").hidden = !state.selectedCandidateKeys.size;
  }
  $("rangeNote").textContent = state.startDate && state.endDate
    ? `處理範圍：${formatDate(state.startDate)} 第 ${state.startPeriod} 節至 ${formatDate(state.endDate)} 第 ${state.endPeriod} 節；調課與互代回補可跨整週搜尋。`
    : "請先設定日期範圍；日期留白時仍可先查看完整週課表。";
}

// 放棄與記錄失敗都只針對選中的那一個選項：寫入協商紀錄後移除；沒有其他選項才退回紅色。
// 被移除的選項不會被藏起來，退回紅色後可以重新勾選。
function removeProposalOption(label, reason = "") {
  const task = activeTask();
  const proposal = task ? getTaskProposal(task.id) : null;
  if (!proposal) return;
  if (proposal.status === "confirmed") {
    updateProposal(proposal.id, "reverted");
    return;
  }
  const candidates = proposalCandidates(proposal);
  const note = reason.trim();
  const chainProgress = isMultiProposal(proposal) ? chainProgressOf(proposal) : null;
  if (chainProgress && !chainProgress.failureDropsOption) {
    // 多角調（除了最後一層還有其他選項）失敗：整條鏈退回紅色，紀錄寫出問的是誰、斷在哪兩層；沒在問誰時就是放棄整條鏈。
    const layer = chainProgress.current;
    if (!layer) {
      updateProposal(proposal.id, "reverted", note, 0, `${label}：整條調課鏈`);
      return;
    }
    const leg = multiChainLayers(candidates[Math.max(chainProgress.pickIndex, 0)])[layer - 1];
    const parts = [`第 ${layer} 層 ${leg?.fromTeacherName ?? ""}↔${leg?.toTeacherName ?? ""}`];
    if (layer < chainProgress.total) parts.push(`第 ${layer + 1} 層 ${leg?.toTeacherName ?? ""}↔${[...new Set(candidates.map((candidate) => multiChainLayers(candidate)[layer]?.toTeacherName ?? ""))].join("／")}`);
    const failed = label === "記錄失敗";
    if (failed) proposal.failedLayer = layer;
    updateProposal(proposal.id, failed ? "failed" : "reverted", note, 0, `${label}：${leg?.toTeacherName ?? ""}（${parts.join("、")}）`);
    return;
  }
  const selectedIndex = chainProgress ? chainProgress.pickIndex : candidates.length === 1 ? 0 : candidates.findIndex((candidate) => state.selectedCandidateKeys.has(candidateKey(candidate)));
  if (selectedIndex < 0) return;
  // 多角調的選項只差最後一層，寫最後一層的老師才分得出是哪一個。
  const name = (chainProgress ? multiChainLayers(candidates[selectedIndex]).at(-1)?.toTeacherName : candidates[selectedIndex].teacher?.name) ?? "未指定教師";
  const event = { proposalId: proposal.id, action: `${label}：${name}`, reason: note, fromStatus: proposal.status, toStatus: proposal.status, at: new Date().toISOString() };
  proposal.events.push(event);
  state.events.unshift(event);
  if (candidates.length <= 1) {
    updateProposal(proposal.id, "reverted", ""); // 原因已寫在上一筆紀錄，不重複
    return;
  }
  proposal.candidates = candidates;
  proposal.candidates.splice(selectedIndex, 1);
  proposal.assignments = proposal.candidates.flatMap((candidate) => proposalAssignments(candidate, task));
  state.selectedCandidateKeys.clear();
  state.candidatePlanDates.clear();
  // 只剩一個方案時與重新開啟課務的行為一致：自動選定並切到該教師週課表。
  if (proposal.candidates.length === 1) {
    state.selectedCandidateKeys.add(candidateKey(proposal.candidates[0]));
    state.boardTeacherCode = proposalBoardTeacherCode({ status: "confirmed", candidates: proposal.candidates, finalCandidateIndex: 0 });
  } else {
    state.boardTeacherCode = state.currentTeacherCode;
  }
  saveDraft();
  renderAll();
}

// 取消某一位老師的同意，紀錄保留。取消倒數第二位時，他當初沒勾的選項放回來讓他重選；因他同意才定的日期一併清掉。
function undoChainLayer(proposal, key) {
  const before = multiChainProgress(proposal);
  const item = chainLegs(proposal).find((entry) => entry.key === key);
  if (proposal.status !== "confirming" || !item || !before.agreed.has(key)) return;
  setChainAgreed(proposal, key, false);
  if (item.layer === before.total - 1 && Array.isArray(proposal.droppedFinals)) {
    proposal.candidates = [...proposalCandidates(proposal), ...proposal.droppedFinals];
    delete proposal.droppedFinals;
  }
  // 放回來的選項也要帶著共用那幾堂目前的日期；他自己那一堂的同意與日期照舊。
  const after = multiChainProgress(proposal);
  const dates = chainLegs(proposal).map((entry) => [entry.key, chainLegDates(proposal, entry.key)]);
  dates.forEach(([legKey, list]) => setChainLegDates(proposal, legKey, chainLegDatable(proposal, after, legKey) ? list : []));
  const event = { proposalId: proposal.id, action: `退回：取消 ${item.leg.toTeacherName ?? ""} 的同意`, fromStatus: proposal.status, toStatus: proposal.status, at: new Date().toISOString() };
  proposal.events.push(event);
  state.events.unshift(event);
  state.selectedCandidateKeys.clear();
  saveDraft();
  renderAll();
}

// 舊存檔的「問到第幾位」第一次更動時就換成「哪幾位同意」。
// 以存檔內容為準增減：暫時移到 droppedFinals 的選項，他的同意也要留著，放回來時才不會遺失。
function setChainAgreed(proposal, key, agreed) {
  const keys = new Set(Array.isArray(proposal.agreedLegs) ? proposal.agreedLegs : multiChainProgress(proposal).agreed);
  if (agreed) keys.add(key); else keys.delete(key);
  proposal.agreedLegs = [...keys];
  delete proposal.confirmedLayers;
  delete proposal.chainPick;
}

// 多角調一位一位確認，順序由使用者決定：第 k 位老師要同時答應第 k 層與第 k+1 層；倒數第二位沒勾的最後一層選項記一筆後移除。
function confirmChainLayer(proposal) {
  const progress = chainProgressOf(proposal);
  if (!progress.current) return;
  const log = (action) => {
    const event = { proposalId: proposal.id, action, fromStatus: proposal.status, toStatus: proposal.status, at: new Date().toISOString() };
    proposal.events.push(event);
    state.events.unshift(event);
  };
  let candidates = proposalCandidates(proposal);
  const leg = multiChainLayers(candidates[progress.pickIndex])[progress.current - 1];
  const askedName = leg?.toTeacherName ?? "";
  const chosen = candidates.filter((candidate) => state.selectedCandidateKeys.has(candidateKey(candidate)));
  const choosing = progress.penultimate && candidates.length > 1;
  if (choosing && !chosen.length) return;
  setChainAgreed(proposal, progress.focusKey, true); // 要在移除選項之前：舊存檔靠候選順序換算
  if (choosing) {
    const keep = chosen;
    proposal.droppedFinals = candidates.filter((candidate) => !keep.includes(candidate));
    proposal.droppedFinals.forEach((candidate) => {
      const dropped = multiChainLayers(candidate).at(-1);
      log(`${askedName} 不願意換：${dropped?.toTeacherName ?? ""}的「${lessonBrief(dropped?.toLesson)}」`);
    });
    proposal.candidates = candidates = keep;
    state.candidatePlanDates.clear(); // 已存檔；不清掉的話，被移除選項的日期還會留在欄頭
    proposal.assignments = keep.flatMap((candidate) => proposalAssignments(candidate, activeTask()));
  }
  const next = progress.lastLayer ? "" : `、第 ${progress.current + 1} 層 ${askedName}↔${[...new Set(candidates.map((item) => multiChainLayers(item)[progress.current]?.toTeacherName ?? ""))].join("／")}`;
  log(`${askedName} 同意：第 ${progress.current} 層 ${leg?.fromTeacherName ?? ""}↔${askedName}${next}`);
  state.chainFocus = null;
  state.selectedCandidateKeys.clear();
  saveDraft();
  renderAll();
  $("dataStatus").textContent = `${askedName} 同意了，可先設日期或再問下一位。`;
}

// 多角調的失敗分支只標記「已復原」，不刪除紀錄。
function restoreMultiBranch(key) {
  const item = state.multiFailedBranches.find((branch) => branch.key === key && !branch.restoredAt);
  if (!item) return;
  item.restoredAt = new Date().toISOString();
  state.events.unshift({ proposalId: "", taskId: item.taskId, action: `復原多角調分支（原失敗原因：${item.reason || "未填寫原因"}）`, at: item.restoredAt });
  saveDraft();
  renderAll();
}

function scheduleMultiAngleRender() {
  if (multiAngleRenderTimer) window.clearTimeout(multiAngleRenderTimer);
  multiAngleRenderTimer = window.setTimeout(() => {
    multiAngleRenderTimer = 0;
    renderAll();
  }, 0);
}

// 只有「已確認」的方案才會鎖定節次；詢問中／待確認的方案不鎖定，只會在課表上提示有其他候選。
function assignmentSlotKey(assignment) {
  // 有實際日期時只保留那一天；只有日期未定時才用同星期同節次。
  return slotKey(assignment.teacherCode, assignment.date || assignment.day, assignment.period);
}

function reservedSlotOwners(excludeTaskId = "") {
  const owners = new Map();
  for (const proposal of state.proposals) {
    if (proposal.status !== "confirmed") continue;
    if (excludeTaskId && proposal.targetTaskId === excludeTaskId) continue;
    for (const assignment of proposal.assignments ?? []) {
      owners.set(assignmentSlotKey(assignment), proposal);
      const classCode = state.model.lessonById.get(assignment.lessonId)?.classCode;
      if (classCode) owners.set(slotKey("class", classCode, assignment.date || assignment.day, assignment.period), proposal);
    }
  }
  return owners;
}

function reservedSlots(excludeTaskId = "") {
  return new Set(reservedSlotOwners(excludeTaskId).keys());
}

// 這個候選與「已確認」的其他課務調課衝堂時，回傳那個已確認的方案。
function candidateConflict(candidate, task) {
  if (!task) return null;
  const owners = reservedSlotOwners(task.id);
  if (!owners.size) return null;
  const targetLock = reservedSlotKey(state.model, owners, { ...task.lesson, date: task.date });
  if (targetLock) return owners.get(targetLock);
  for (const assignment of proposalAssignments(candidate, task)) {
    const classCode = state.model.lessonById.get(assignment.lessonId)?.classCode;
    const lock = reservedSlotKey(state.model, owners, { ...assignment, classCode });
    if (lock) return owners.get(lock);
  }
  return null;
}

// 其他「待確認」課務的候選也佔用同一節時（例如你的同一個空堂被好幾個課務當成回補時段），回傳那些方案。
function candidateClaims(candidate, task) {
  if (!task || candidate?.schoolAssignment) return [];
  const mine = new Set(proposalAssignments(candidate, task).map(assignmentSlotKey));
  if (!mine.size) return [];
  return state.proposals.filter((proposal) => proposal.status === "confirming" && proposal.targetTaskId !== task.id
    && (proposal.assignments ?? []).some((assignment) => mine.has(assignmentSlotKey(assignment))));
}

function proposalAssignments(candidate, task) {
  const assignments = [];
  if (!task) return assignments;
  if (isSchoolAssignment(candidate)) return assignments;
  const initiatorCode = initiatorCodeOf(task);
  const addAssignment = (assignment) => {
    const key = [assignment.teacherCode, assignment.day, assignment.date ?? "", assignment.period, assignment.lessonId ?? ""].join("|");
    if (!assignments.some((item) => [item.teacherCode, item.day, item.date ?? "", item.period, item.lessonId ?? ""].join("|") === key)) {
      assignments.push(assignment);
    }
  };
  // plainCandidate 會把未設定的 targetDate 存成空字串，因此不能用 ??。
  const targetDate = candidate.targetDate || task.date;
  // 調課是整堂課換走，協同授課整組都算；代課與互代是一個人替一個人，協同的另一位仍在原班上課。
  for (const teacherCode of candidate.type === "調課" ? swapTeacherCodes(candidate, task) : [candidate.teacher.code, initiatorCode]) {
    addAssignment({ teacherCode, day: task.lesson.day, date: targetDate, period: task.lesson.period, lessonId: task.lesson.id });
  }
  if (candidate.reciprocal) {
    const reciprocalSegmentIndex = candidate.type === "多角調" ? multiReciprocalLegIndex(candidate) : 0;
    const savedReciprocalDates = candidate.plannedSegmentDates?.find((segment) => segment?.index === reciprocalSegmentIndex)?.dates ?? [];
    const liveSegment = candidatePlanningSegments(candidate, task).find((segment) => segment.index === reciprocalSegmentIndex);
    const liveDates = liveSegment ? [...(state.candidatePlanDates.get(liveSegment.key) ?? [])] : [];
    const plannedReciprocalDates = liveDates.length ? liveDates : savedReciprocalDates;
    const reciprocalDates = candidate.reciprocal.date ? [candidate.reciprocal.date] : plannedReciprocalDates.length ? plannedReciprocalDates : [""];
    const teacherCodes = candidate.type === "多角調" ? [initiatorCode] : swapTeacherCodes(candidate, task); // 多角調各層的老師在下面逐層記
    for (const date of reciprocalDates) {
      for (const teacherCode of teacherCodes) addAssignment({ teacherCode, day: candidate.reciprocal.day, date, period: candidate.reciprocal.period, lessonId: candidate.reciprocal.id });
    }
  }
  for (const step of candidate.legs ?? candidate.chain ?? []) {
    if (step.fromTeacherCode && step.fromLesson) {
      // 每一層原節次那堂都在原課務當天；換過來那堂才在調課日期。牽涉的老師在這兩個時段都算占用。
      const fromDate = step.fromLesson.date || task.date;
      for (const teacherCode of legTeacherCodes(step)) {
        addAssignment({ teacherCode, day: step.fromLesson.day, date: fromDate, period: step.fromLesson.period, lessonId: step.fromLesson.id });
        addAssignment({ teacherCode, day: step.toLesson?.day, date: step.toDate ?? step.toLesson?.date, period: step.toLesson?.period, lessonId: step.toLesson?.id ?? "" });
      }
    } else {
      addAssignment({ teacherCode: step.teacherCode, day: step.day, date: step.date, period: step.period, lessonId: step.covers?.id ?? "" });
    }
  }
  return assignments;
}

function multiReciprocalLegIndex(candidate) {
  const id = candidate.reciprocal?.id;
  const index = (candidate.legs ?? []).findIndex((leg) => leg.toLesson?.id === id || leg.fromLesson?.id === id);
  return index < 0 ? -1 : index;
}

function plainCandidate(candidate) {
  const task = activeTask();
  const plannedSegments = candidatePlanningSegments(candidate, task).map((segment) => ({
    index: segment.index,
    label: segment.label,
    dates: [...(state.candidatePlanDates.get(segment.key) ?? [])],
  }));
  return {
    type: candidate.type,
    angle: candidate.angle,
    label: candidate.label,
    teacher: { code: candidate.teacher.code, name: candidate.teacher.name },
    target: candidate.target,
    reciprocal: candidate.reciprocal,
    chain: candidate.chain ?? [],
    displayChain: candidate.displayChain ?? candidate.chain ?? [],
    legs: candidate.legs ?? [],
    firstAdjustment: candidate.firstAdjustment ?? null,
    coTeaching: candidate.coTeaching ?? null,
    multiPath: candidate.multiPath ?? [],
    multiComplete: candidate.multiComplete ?? candidate.type !== "多角調",
    schoolAssignment: Boolean(candidate.schoolAssignment),
    assignedTeacher: candidate.assignedTeacher ?? null,
    targetDate: candidate.targetDate ?? "",
    adjustmentChain: candidate.adjustmentChain ?? candidate.displayChain ?? candidate.chain ?? [],
    inquiryChain: candidate.inquiryChain ?? [...(candidate.adjustmentChain ?? candidate.displayChain ?? candidate.chain ?? [])].reverse(),
    directChildCount: candidate.directChildCount ?? candidate.childCount ?? null,
    descendantCount: candidate.descendantCount ?? candidate.totalDescendantCount ?? null,
    teacherCodes: candidate.teacherCodes ?? [],
    plannedDates: plannedSegments.flatMap((segment) => segment.dates),
    plannedSegmentDates: plannedSegments,
  };
}

// 暫存：把目前選的日期寫進黃色（待確認）方案但不確認；紅色階段則等同先送出方案。停留在目前頁面。
function stashSelection() {
  const task = activeTask();
  if (!task) return;
  const proposal = getTaskProposal(task.id);
  if (!proposal) {
    saveSelection();
    $("dataStatus").textContent = "已暫存（待確認）。";
    return;
  }
  if (proposal.status === "confirmed") return;
  proposal.candidates = proposalCandidates(proposal).map((candidate) => {
    candidatePlanningSegments(candidate, task).forEach((segment) => ensureCandidatePlanSegment(candidate, task, segment));
    return { ...candidate, ...pickPlanned(plainCandidate(candidate)) };
  });
  const event = { proposalId: proposal.id, action: "暫存日期", fromStatus: proposal.status, toStatus: proposal.status, at: new Date().toISOString() };
  proposal.events.push(event);
  state.events.unshift(event);
  saveDraft();
  renderAll();
  $("dataStatus").textContent = "已暫存日期。";
}
// 有更改才顯示暫存：紅色階段有選方案；黃色階段日期與已存內容不同。
// 最終確認所需：每個要選日期的段落都已選到一個合法日期（代課／學校排代免）。
function planDatesComplete(candidate, task) {
  if (!candidate || !task || candidate.type === "代課" || candidate.schoolAssignment) return true;
  const segments = candidatePlanningSegments(candidate, task);
  if (candidate.type === "多角調" && !segments.length) return false;
  return segments.every((segment) => segmentSettled(candidate, task, segment));
}
// 這一段已選定唯一、而且仍然合法的日期。沒有合法日期就不能算完成。
function segmentSettled(candidate, task, segment) {
  const options = segmentDateOptions(segment, task);
  const selected = [...ensureCandidatePlanSegment(candidate, task, segment)];
  return selected.length === 1 && options.includes(selected[0]);
}
function hasUnsavedChanges(task, proposal) {
  if (!proposal) return state.selectedCandidateKeys.size > 0;
  return proposalCandidates(proposal).some((candidate) => candidatePlanningSegments(candidate, task).some((segment) => {
    const current = state.candidatePlanDates.get(segment.key);
    if (!current) return false;
    const saved = Array.isArray(candidate.plannedSegmentDates)
      ? candidate.plannedSegmentDates.find((item) => item?.index === segment.index)?.dates
      : segment.index === 0 ? candidate.plannedDates : null;
    const savedList = segment.fixedDate && !(saved ?? []).length ? [segment.fixedDate] : [...(saved ?? [])];
    return [...current].sort().join("|") !== savedList.sort().join("|");
  }));
}
function pickPlanned(plain) {
  return { plannedDates: plain.plannedDates, plannedSegmentDates: plain.plannedSegmentDates };
}

function returnToMainBoard() {
  const returnTaskId = state.activeTaskId;
  state.activeTaskId = "";
  state.boardTeacherCode = state.currentTeacherCode;
  state.selectedCandidateKeys.clear();
  state.multiPathSelections.clear();
  state.candidatePlanDates.clear();
  renderAll();
  const returnCell = returnTaskId ? document.querySelector(`#weeklyBoard [data-task-id="${CSS.escape(returnTaskId)}"]`) : null;
  returnCell?.focus({ preventScroll: false });
}

function saveSelection() {
  const task = activeTask();
  if (!task) return;
  const candidates = selectedVisibleCandidates();
  if (!candidates.length) return;
  const plainCandidates = candidates.map(plainCandidate);
  const proposal = {
    id: `proposal-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    targetTaskId: task.id,
    candidates: plainCandidates,
    assignments: plainCandidates.flatMap((candidate) => proposalAssignments(candidate, task)),
    status: candidates.length === 1 && isSchoolAssignment(candidates[0]) ? "confirmed" : "confirming",
    finalCandidateIndex: candidates.length === 1 && isSchoolAssignment(candidates[0]) ? 0 : undefined,
    createdAt: new Date().toISOString(),
    events: [{ action: "建立待確認", at: new Date().toISOString() }],
  };
  const createdEvent = { proposalId: proposal.id, action: proposal.status === "confirmed" ? "學校排代已確認" : "建立待確認", at: new Date().toISOString() };
  proposal.events = [createdEvent];
  state.proposals.unshift(proposal);
  state.events.unshift(createdEvent);
  state.selectedTaskIds.add(task.id);
  state.selectedCandidateKeys.clear();
  state.multiPathSelections.clear();
  state.candidatePlanDates.clear();
  saveDraft();
  // 按下「確定」後回到主課表，課務依狀態顯示為黃色或綠色。
  returnToMainBoard();
}

function applyPlannedDates(candidate, task) {
  const segments = candidatePlanningSegments(candidate, task);
  const selected = segments.map((segment) => ({
    ...segment,
    dates: [...ensureCandidatePlanSegment(candidate, task, segment)],
  }));
  const plannedDates = selected.flatMap((segment) => segment.dates);
  candidate.plannedDates = plannedDates;
  candidate.plannedSegmentDates = selected.map((segment) => ({
    index: segment.index,
    label: segment.label,
    dates: segment.dates,
  }));
  // 多角調的對應課不一定在第 1 段；要取「包含這堂對應課」那一段的日期。
  const reciprocalSegmentIndex = candidate.type === "多角調" ? multiReciprocalLegIndex(candidate) : 0;
  const reciprocalDate = selected.find((segment) => segment.index === reciprocalSegmentIndex)?.dates[0];
  if (candidate.reciprocal && reciprocalDate) {
    candidate.reciprocal = { ...candidate.reciprocal, date: reciprocalDate };
  }
  if (candidate.type === "互代" && selected[1]?.dates[0]) {
    candidate.targetDate = selected[1].dates[0];
  }
  if (candidate.type === "多角調" && Array.isArray(candidate.legs)) {
    const dateByLeg = new Map(selected.map((segment) => [segment.index, segment.dates[0] ?? ""]));
    const decorate = (step, fallbackIndex = 0) => {
      if (!step?.fromLesson || !step?.toLesson) return step;
      const index = candidate.legs.findIndex((leg) =>
        leg.fromTeacherCode === step.fromTeacherCode &&
        leg.toTeacherCode === step.toTeacherCode &&
        leg.fromLesson?.id === step.fromLesson?.id &&
        leg.toLesson?.id === step.toLesson?.id,
      );
      const date = dateByLeg.get(index < 0 ? fallbackIndex : index) ?? "";
      const fromDate = step.fromLesson.date || task.date; // 每一層的原節次那堂都在原課務當天
      return { ...step, adjustmentDate: date, date, fromDate, toDate: date };
    };
    candidate.legs = candidate.legs.map((leg, index) => decorate(leg, index));
    candidate.chain = (candidate.chain ?? []).map((step, index) => decorate(step, index));
    candidate.displayChain = (candidate.displayChain ?? []).map((step, index) => decorate(step, index));
    candidate.adjustmentChain = (candidate.adjustmentChain ?? []).map((step, index) => decorate(step, index));
    candidate.inquiryChain = (candidate.inquiryChain ?? []).map((step, index) => decorate(step, index));
  }
  return selected;
}

// 需要日期的方案（調課／互代／多角調）尚未選好合法日期。
function candidateNeedsDate(candidate, task) {
  return !planDatesComplete(candidate, task);
}

// 同一條多角調裡，每位老師在原節次只能接手一堂（協同授課整組都算）；新方案搜尋時已排除，這裡擋舊存檔。
function chainDoubleBooked(candidate) {
  const takers = (candidate.type === "多角調" ? candidate.legs ?? [] : []).flatMap((leg) => leg.coTeaching?.requiresAllTeachers ? [...new Set([leg.toTeacherCode, ...(leg.coTeaching.reciprocalTeacherCodes ?? [])])] : [leg.toTeacherCode]);
  return new Set(takers).size !== takers.length;
}

function updateProposal(id, status, reason = "", candidateIndex = 0, actionText = "") {
  const proposal = state.proposals.find((item) => item.id === id);
  if (!proposal) return;
  const previousStatus = proposal.status;
  const candidates = proposalCandidates(proposal);
  const primaryCandidate = candidates[status === "confirmed" ? candidateIndex : proposal.finalCandidateIndex ?? candidateIndex] ?? candidates[0];
  let dated = primaryCandidate;
  const task = taskFromProposal(proposal);
  if (status === "confirmed" && primaryCandidate && task && primaryCandidate.type !== "代課" && !primaryCandidate.schoolAssignment) {
    if (candidateNeedsDate(primaryCandidate, task)) {
      $("dataStatus").textContent = "請先選調課日期。";
      return;
    }
    if (primaryCandidate.type === "多角調" && !multiChainProgress(proposal).complete.includes(candidateIndex)) {
      $("dataStatus").textContent = "還有老師沒有同意。";
      return;
    }
    if (chainDoubleBooked(primaryCandidate)) {
      $("dataStatus").textContent = "有老師在原節次被排了兩堂課：請改選其他方案。";
      return;
    }
    // 先在副本上套日期，衝堂被擋下時原方案才不會留下舊日期。
    dated = { ...primaryCandidate };
    applyPlannedDates(dated, task);
  }
  if (status === "confirmed" && primaryCandidate && task && candidateConflict(dated, task)) {
    $("dataStatus").textContent = "與其他課務衝堂：請改日期或改選其他方案。";
    return;
  }
  proposal.status = status;
  proposal.reason = reason;
  if (status === "confirmed") {
    Object.assign(primaryCandidate, dated);
    proposal.finalCandidateIndex = candidateIndex;
    proposal.assignments = proposalAssignments(primaryCandidate, task);
  }
  const action = actionText || (status === "confirmed"
    ? "確認完成"
    : status === "failed"
    ? "記錄失敗"
    : status === "reverted" && previousStatus === "confirmed"
    ? "撤回已確認方案，退回待處理"
    : "退回待處理");
  const event = { proposalId: id, action, fromStatus: previousStatus, toStatus: status, reason, at: new Date().toISOString() };
  proposal.events.push(event);
  state.events.unshift(event);
  if (status === "reverted" || status === "failed") {
    state.boardTeacherCode = state.currentTeacherCode;
    state.selectedCandidateKeys.clear();
    state.candidatePlanDates.clear();
  }
  saveDraft();
  // 按下「確認」後回到主課表。
  if (status === "confirmed") returnToMainBoard();
  else renderAll();
}

// ===== 不靠後端的保存：自動存在這台裝置，並可下載／上傳安排檔 =====
const LOCAL_ARRANGEMENT_KEY = "timetable-swap-adjustment-arrangement";
const localArrangementKey = () => `${LOCAL_ARRANGEMENT_KEY}:${snapshotId(state.model?.snapshot)}`;

// 只含調代課安排本身（不含整份課表），所以檔案很小，也不會把課表資料帶走。
function arrangementState() {
  return {
    snapshot: state.model?.snapshot ?? null,
    currentTeacherCode: state.currentTeacherCode,
    startDate: state.startDate,
    endDate: state.endDate,
    startPeriod: state.startPeriod,
    endPeriod: state.endPeriod,
    exchangeDays: [...state.exchangeDays],
    multiAngleFilter: state.multiAngleFilter,
    exchangeDayOverrides: [...state.exchangeDayOverrides],
    substitutePoolSource: state.substitutePoolSource,
    homeroomSelections: state.homeroomSelections,
    multiFailedBranches: state.multiFailedBranches,
    proposals: state.proposals,
    events: state.events,
  };
}

// 課表版本識別：安排要對得上同一版課表才可靠。
function snapshotId(snapshot) {
  return [snapshot?.term ?? "", snapshot?.fetchedAt ?? ""].join("|");
}

function writeLocalArrangement() {
  try {
    localStorage.setItem(localArrangementKey(), JSON.stringify({ version: 1, savedAt: new Date().toISOString(), state: arrangementState() }));
  } catch {
    // 本機儲存不可用（例如無痕模式）時，仍可用「下載安排」備份。
  }
}

function restoreLocalArrangement() {
  try {
    const data = JSON.parse(localStorage.getItem(localArrangementKey()) ?? "null");
    if (!Array.isArray(data?.state?.proposals)) return false;
    applySavedState(data.state);
    return true;
  } catch {
    return false;
  }
}

async function exportArrangement() {
  const teacherName = currentTeacher()?.name ?? "";
  const data = { format: "timetable-swap-adjustment", version: 1, exportedAt: new Date().toISOString(), teacherName, state: arrangementState() };
  const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  reportDownload(await downloadBlob(new Blob([JSON.stringify(data)], { type: "application/json" }), `調代課安排_${teacherName || "未選教師"}_${stamp}.json`), "已下載安排。");
}

async function importArrangement(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data?.format !== "timetable-swap-adjustment" || !data.state) throw new Error("這不是調代課安排檔。");
    if (snapshotId(data.state.snapshot) !== snapshotId(state.model?.snapshot)
      && !(await confirmDialog("這份安排是用另一版課表建立的，課務可能對不上。仍要載入嗎？", "課表版本不同", "仍要載入", "取消"))) return;
    if (state.proposals.length && !(await confirmDialog("載入後會取代目前畫面上的安排。要繼續嗎？", "取代目前安排", "取代", "取消"))) return;
    applySavedState(data.state);
    writeLocalArrangement();
    $("dataStatus").textContent = `已復原：${state.proposals.length} 筆課務安排。`;
  } catch (error) {
    $("dataStatus").textContent = `復原失敗：${error.message}`;
  }
}

function saveDraft() {
  writeLocalArrangement();
}

// 上傳的安排檔不可信：id、status 會被放進 HTML 屬性，只收合法格式的方案。
const PROPOSAL_STATUSES = ["confirming", "confirmed", "failed", "reverted"];
function isValidSavedProposal(proposal) {
  return Boolean(proposal) && typeof proposal.id === "string" && /^[A-Za-z0-9_.-]{1,80}$/.test(proposal.id)
    && PROPOSAL_STATUSES.includes(proposal.status) && typeof proposal.targetTaskId === "string";
}

// 把保存的狀態（本機自動存檔或安排檔）套回畫面；課表本身不在內，沿用目前載入的課表。
function applySavedState(saved) {
  state.currentTeacherCode = state.model.teachers.some((teacher) => teacher.code === saved.currentTeacherCode)
    ? saved.currentTeacherCode
    : state.currentTeacherCode;
  state.boardTeacherCode = state.currentTeacherCode;
  state.startDate = saved.startDate ?? "";
  state.endDate = saved.endDate ?? "";
  state.startPeriod = saved.startPeriod ?? 1;
  state.endPeriod = saved.endPeriod ?? (availablePeriods().at(-1) ?? 7);
  state.multiAngleFilter = ["min", "3", "4", "5"].includes(String(saved.multiAngleFilter)) ? String(saved.multiAngleFilter) : "min";
  const savedExchangeDays = Array.isArray(saved.exchangeDays) ? saved.exchangeDays : DEFAULT_EXCHANGE_DAYS;
  state.exchangeDays = new Set(savedExchangeDays.filter((day) => VISIBLE_DAYS.includes(day)));
  state.exchangeDayOverrides = new Set((Array.isArray(saved.exchangeDayOverrides) ? saved.exchangeDayOverrides : []).filter((day) => day !== "六" && VISIBLE_DAYS.includes(day)));
  state.substitutePoolSource = saved.substitutePoolSource === "subject" ? "subject" : "class";
  state.homeroomSelections = saved.homeroomSelections && typeof saved.homeroomSelections === "object"
    ? Object.fromEntries(Object.entries(saved.homeroomSelections).filter(([classCode, teacherCode]) => classCode && typeof teacherCode === "string"))
    : {};
  state.multiFailedBranches = Array.isArray(saved.multiFailedBranches)
    ? saved.multiFailedBranches.filter((item) => item && typeof item.key === "string" && typeof item.taskId === "string")
    : [];
  state.proposals = Array.isArray(saved.proposals)
    ? saved.proposals.filter(isValidSavedProposal).map((proposal) => ({ ...proposal, events: Array.isArray(proposal?.events) ? proposal.events : [] }))
    : [];
  state.events = Array.isArray(saved.events) ? saved.events : [];
  // 舊存檔只把日期記在選定的那個方案：移到最前面，並把共用那幾堂的日期同步給其他方案。
  state.candidatePlanDates.clear();
  for (const proposal of state.proposals) {
    // 舊版已確認的調課少記了對方與中間老師的占用時段，依同一個方案重算。
    const finalCandidate = proposal.status === "confirmed" ? proposalCandidates(proposal)[proposal.finalCandidateIndex ?? 0] : null;
    const complete = finalCandidate?.type === "多角調" ? Array.isArray(finalCandidate.legs) && finalCandidate.legs.length : finalCandidate?.reciprocal;
    if (finalCandidate?.teacher && complete && taskFromProposal(proposal)) {
      proposal.assignments = proposalAssignments(finalCandidate, taskFromProposal(proposal));
    }
    const index = Number(proposal.chainPick) || 0;
    if (proposal.status !== "confirming" || Array.isArray(proposal.agreedLegs) || !proposal.candidates?.[index] || !isMultiProposal(proposal) || !taskFromProposal(proposal)) continue;
    proposal.candidates.unshift(...proposal.candidates.splice(index, 1));
    proposal.chainPick = 0;
    chainLegs(proposal).map(({ key }) => [key, chainLegDates(proposal, key)]).forEach(([key, dates]) => setChainLegDates(proposal, key, dates));
  }
  populateControls();
  refreshTasks();
  updateScheduleSummary();
}

function refreshTasks() {
  state.tasks = getTasks();
  if (!state.activeWeekStart || !weekStarts().includes(state.activeWeekStart)) state.activeWeekStart = weekStarts()[0] ?? "";
  if (!state.tasks.some((task) => task.id === state.activeTaskId)) state.activeTaskId = "";
  state.teacherFilter = candidateTeacherCodes();
  state.selectedCandidateKeys.clear();
  state.multiPathSelections.clear();
  state.candidatePlanDates.clear();
  renderAll();
}

// 週六欄只在目前教師於處理範圍內週六真的有課時顯示；換範圍或換老師都要重算，不能沿用上一次的結果。
function syncSaturdayColumn() {
  if (!state.startDate || !state.endDate) return;
  const hasSaturdayLesson = dateRange(state.startDate, state.endDate).some((date) => dateToDay(date) === "六"
    && availablePeriods().some((period) => slotInRange(date, period) && lessonsAt(state.model, state.currentTeacherCode, "六", period, date).length));
  if (hasSaturdayLesson) state.exchangeDays.add("六"); else state.exchangeDays.delete("六");
}

function applyRange() {
  const start = $("startDate").value;
  const end = $("endDate").value;
  const startPeriod = Number($("startPeriod").value);
  const endPeriod = Number($("endPeriod").value);
  if (!start || !end || start > end || (start === end && startPeriod > endPeriod)) {
    $("dataStatus").textContent = start && end && start > end ? "結束日期不能早於起始日期。" : "請檢查日期與節次範圍";
    return;
  }
  state.startDate = start;
  state.endDate = end;
  state.startPeriod = startPeriod;
  state.endPeriod = endPeriod;
  syncSaturdayColumn();
  state.selectedTaskIds.clear();
  state.activeTaskId = "";
  refreshTasks();
  saveDraft();
}

// 狀態訊息固定顯示在視窗上方並朗讀；原本只寫在頁面頂端的小字，操作時看不到。
function initStatusToast() {
  const status = $("dataStatus");
  if (!status || $("statusToast")) return;
  const toast = document.createElement("div");
  toast.id = "statusToast";
  toast.className = "status-toast";
  toast.hidden = true;
  document.body.appendChild(toast);
  let timer = 0;
  new MutationObserver(() => {
    const text = status.textContent.trim();
    if (!text || /^(正在載入|已載入)/.test(text)) return;
    const isError = /無法|失敗|衝堂|不能|不是|找不到|請先|請選擇|請檢查|沒有符合|請改選/.test(text);
    toast.setAttribute("role", isError ? "alert" : "status");
    toast.classList.toggle("is-error", isError);
    toast.textContent = text;
    toast.hidden = false;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { toast.hidden = true; }, isError ? 9000 : 5000);
  }).observe(status, { childList: true, characterData: true, subtree: true });
}

function resetAdjustment() {
  try { localStorage.removeItem(localArrangementKey()); } catch { /* optional storage */ }
  state.startDate = "";
  state.endDate = "";
  state.startPeriod = 1;
  state.endPeriod = availablePeriods().at(-1) ?? 7;
  state.activeWeekStart = "";
  state.exchangeDays = new Set(DEFAULT_EXCHANGE_DAYS);
  state.exchangeDayOverrides.clear();
  state.substitutePoolSource = "class";
  state.homeroomSelections = {};
  state.multiFailedBranches = [];
  state.activeTaskId = "";
  state.selectedTaskIds.clear();
  state.selectedCandidateKeys.clear();
  state.multiPathSelections.clear();
  state.candidatePlanDates.clear();
  state.multiAngleFilter = "min";
  state.candidateSearchCache.clear();
  state.multiSearchCache.clear();
  state.proposals = [];
  state.events = [];
  populateControls();
  refreshTasks();
}

// 站內風格的確認視窗（取代瀏覽器內建 confirm）；回傳 Promise<boolean>。
function confirmDialog(message, title = "請確認", okLabel = "確認", cancelLabel = "取消") {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "app-dialog";
    const form = document.createElement("form");
    form.method = "dialog";
    const eyebrow = document.createElement("p");
    eyebrow.className = "eyebrow";
    eyebrow.textContent = "確認";
    const heading = document.createElement("h2");
    heading.textContent = title;
    const copy = document.createElement("p");
    copy.className = "help-copy";
    copy.textContent = message;
    const actions = document.createElement("div");
    actions.className = "dialog-actions";
    const cancel = document.createElement("button");
    cancel.value = "cancel";
    cancel.className = "button button-secondary";
    cancel.textContent = cancelLabel;
    const ok = document.createElement("button");
    ok.value = "ok";
    ok.className = "button button-primary";
    ok.textContent = okLabel;
    actions.append(cancel, ok);
    form.append(eyebrow, heading, copy, actions);
    dialog.append(form);
    dialog.addEventListener("close", () => {
      const accepted = dialog.returnValue === "ok";
      dialog.remove();
      resolve(accepted);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

// 頁內日曆：原生日期選單無法使用時的備援，選取後與原生欄位一樣觸發 change。
let calendarListeners;
function closeDateCalendar() {
  calendarListeners?.abort();
  document.getElementById("dateCalendar")?.remove();
  if (state.chainDateLeg) {
    state.chainDateLeg = "";
    const board = $("weeklyBoard");
    if (board) drawChainArrows(board);
  }
}

// multi（Set）＝可複選：點一天切換一次、日曆不關，onPick 收到整組日期。
function openDateCalendar(input, allowed = null, anchor = input, onPick = null, onCancel = null, title = "", multi = null) {
  closeDateCalendar();
  const today = todayValue();
  const initial = /^\d{4}-\d{2}-\d{2}$/.test(input.value) ? input.value : allowed?.length ? (allowed.find((d) => d >= today) ?? allowed[0]) : today;
  let year = Number(initial.slice(0, 4));
  let month = Number(initial.slice(5, 7));
  const box = document.createElement("div");
  box.id = "dateCalendar";
  box.className = "date-calendar";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", title ? `選擇日期：${title}` : "選擇日期");
  const draw = () => {
    const first = new Date(year, month - 1, 1);
    const lead = first.getDay(); // 星期日為每週第一天
    const days = new Date(year, month, 0).getDate();
    let cells = "";
    for (let i = 0; i < lead; i += 1) cells += "<span></span>";
    for (let day = 1; day <= days; day += 1) {
      const value = `${year}-${pad(month)}-${pad(day)}`;
      const disabled = allowed ? !allowed.includes(value) : input.min && value < input.min;
      cells += `<button type="button" class="date-calendar-day${(multi ? multi.has(value) : value === input.value) ? " selected" : ""}${value === today ? " today" : ""}" data-calendar-date="${value}"${multi ? ` aria-pressed="${multi.has(value)}"` : ""}${disabled ? " disabled" : ""}>${day}</button>`;
    }
    for (let filled = lead + days; filled < 42; filled += 1) cells += "<span></span>"; // 固定 7 欄 × 6 列
    box.innerHTML = `${title ? `<p class="date-calendar-title">${escapeHtml(title)}</p>` : ""}<div class="date-calendar-head"><button type="button" data-calendar-move="-1" aria-label="上個月">‹</button><strong>${year} 年 ${month} 月</strong><button type="button" data-calendar-move="1" aria-label="下個月">›</button></div><div class="date-calendar-week">${["日", "一", "二", "三", "四", "五", "六"].map((d) => `<span>${d}</span>`).join("")}</div><div class="date-calendar-grid">${cells}</div>${onCancel ? `<button type="button" class="button button-secondary date-calendar-cancel" data-calendar-cancel>${multi ? "清除日期" : "取消選取"}</button>` : ""}${multi ? '<button type="button" class="button button-primary date-calendar-cancel" data-calendar-done>完成</button>' : ""}`;
  };
  box.addEventListener("click", (event) => {
    event.stopPropagation();
    const move = event.target.closest("[data-calendar-move]");
    if (move) {
      month += Number(move.dataset.calendarMove);
      if (month < 1) { month = 12; year -= 1; }
      if (month > 12) { month = 1; year += 1; }
      draw();
      return;
    }
    if (event.target.closest("[data-calendar-cancel]")) {
      closeDateCalendar();
      onCancel?.();
      return;
    }
    if (event.target.closest("[data-calendar-done]")) {
      closeDateCalendar();
      return;
    }
    const pick = event.target.closest("[data-calendar-date]");
    if (!pick || pick.disabled) return;
    if (multi) {
      const value = pick.dataset.calendarDate;
      if (!multi.delete(value)) multi.add(value);
      draw();
      box.querySelector(`[data-calendar-date="${value}"]`)?.focus({ preventScroll: true });
      onPick([...multi].sort());
      return;
    }
    closeDateCalendar();
    if (onPick) {
      onPick(pick.dataset.calendarDate);
      return;
    }
    input.value = pick.dataset.calendarDate;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  draw();
  document.body.appendChild(box);
  // 日期選單要完整落在畫面內：下方放得下放下方，否則放上方；上下都放不下就先捲動頁面（課程仍保持可見）。
  const margin = 8;
  const place = () => {
    const rect = (anchor ?? input).getBoundingClientRect();
    const height = box.offsetHeight;
    const below = rect.bottom + 4;
    const above = rect.top - 4 - height;
    if (below + height <= window.innerHeight - margin) return { rect, top: below };
    if (above >= margin) return { rect, top: above };
    return { rect, top: null };
  };
  let placed = place();
  if (placed.top === null) {
    const rect = placed.rect;
    const need = rect.bottom + 4 + box.offsetHeight + margin - window.innerHeight;
    window.scrollBy(0, Math.max(0, Math.min(need, rect.top - margin)));
    placed = place();
    if (placed.top === null) placed.top = Math.max(margin, window.innerHeight - box.offsetHeight - margin);
  }
  box.style.top = `${placed.top + window.scrollY}px`;
  box.style.left = `${Math.max(margin, Math.min(placed.rect.left + window.scrollX, window.innerWidth - box.offsetWidth - margin))}px`;
  const dismiss = (event) => {
    if (event.type === "keydown" ? event.key !== "Escape" : box.contains(event.target) || event.target === input || anchor?.contains?.(event.target)) return;
    closeDateCalendar();
  };
  calendarListeners = new AbortController();
  const options = { capture: true, signal: calendarListeners.signal };
  document.addEventListener("click", dismiss, options);
  document.addEventListener("keydown", dismiss, options);
}

// 選日期的唯一方式：點課表上的對應課，日曆直接顯示在該課下方，只能選合法上課日；可重複點選更改。
function promptPlanDate(candidate, task) {
  if (!candidate || !task || candidate.type === "代課" || candidate.schoolAssignment) return;
  const segments = candidatePlanningSegments(candidate, task).filter((item) => !item.fixedDate);
  if (!segments.length) return;
  const key = candidateKey(candidate);
  // 先補還沒選的段落；都選好了就輪流重選各段，所以可以重複更改。
  let segment = segments.find((item) => !segmentSettled(candidate, task, item));
  if (!segment) {
    const cursor = ((state.planDateCursor.get(key) ?? -1) + 1) % segments.length;
    state.planDateCursor.set(key, cursor);
    segment = segments[cursor];
  }
  const proposal = segment.leg ? getTaskProposal(task.id) : null;
  const chosen = ensureCandidatePlanSegment(candidate, task, segment);
  const options = segmentDateOptions(segment, task);
  // 多角調先前談好好幾天時，只從那幾天挑一天定案。
  const agreedDays = options.filter((date) => chosen.has(date));
  const allowed = agreedDays.length > 1 ? agreedDays : options;
  if (!allowed.length) {
    $("dataStatus").textContent = "沒有可選日期。";
    return;
  }
  // 多角調：日曆開在這一段（層）的格子下方。
  const anchor = (segment.leg && chainLegElement(legSignature(segment.leg)))
    || ([...document.querySelectorAll("#weeklyBoard [data-candidate-key], #taskWeeklyBoard [data-candidate-key]")]
      .find((el) => el.dataset.candidateKey === key)?.closest(".board-option") ?? $("weeklyBoard"));
  anchor.scrollIntoView({ block: "nearest" });
  const current = chosen.size === 1 ? [...chosen][0] : "";
  const virtualInput = { value: current, min: "", getBoundingClientRect: () => anchor.getBoundingClientRect() };
  openDateCalendar(virtualInput, allowed, anchor, (value) => {
    if (!allowed.includes(value)) {
      $("dataStatus").textContent = "此日期不可選。";
      return;
    }
    if (proposal) {
      setChainLegDates(proposal, legSignature(segment.leg), [value]);
      saveDraft();
    } else state.candidatePlanDates.set(segment.key, new Set([value]));
    renderAll();
    // 還有沒選日期的段落（互代、多角調）就接著跳下一段。
    const nextCandidate = candidate;
    if (nextCandidate && candidatePlanningSegments(nextCandidate, task).some((item) => !item.fixedDate && !segmentSettled(nextCandidate, task, item))) promptPlanDate(nextCandidate, task);
  }, segment.leg ? null : () => cancelCandidateSelection(candidate, task), segment.leg ? `${segment.leg.fromTeacherName ?? ""} ↔ ${segment.leg.toTeacherName ?? ""}` : "");
  if (segment.leg) {
    state.chainDateLeg = legSignature(segment.leg);
    drawChainArrows($("weeklyBoard"));
  }
  const calendar = $("dateCalendar");
  if (calendar) calendar.dataset.candidateKey = key;
}

function chainLegElement(key) {
  return [...document.querySelectorAll("#weeklyBoard [data-chain-leg]")].find((element) => element.dataset.chainLeg === key);
}

// 老師同意後先記下可行的日期：可以點好幾天，也可以都不點。每點一下就存檔。
function promptChainLegDates(proposal, key) {
  const item = chainLegs(proposal).find((entry) => entry.key === key);
  if (!item) return;
  const allowed = segmentDateOptions(item.segment, item.task);
  if (!allowed.length) {
    $("dataStatus").textContent = "沒有可選日期。";
    return;
  }
  const save = (dates) => {
    setChainLegDates(proposal, key, dates);
    saveDraft();
    renderAll();
  };
  const anchor = chainLegElement(key) ?? $("weeklyBoard");
  anchor.scrollIntoView({ block: "nearest" });
  const dates = chainLegDates(proposal, key).filter((date) => allowed.includes(date)); // 後來被別的課務占用的日期不帶進來
  openDateCalendar({ value: dates[0] ?? "", min: "" }, allowed, anchor, save, () => save([]), `${item.leg.fromTeacherName ?? ""} ↔ ${item.leg.toTeacherName ?? ""}：可選多天`, new Set(dates));
  state.chainDateLeg = key;
  drawChainArrows($("weeklyBoard"));
}

// 取消選取一個方案（不動已保存的課務狀態）。
function cancelCandidateSelection(candidate, task) {
  const key = candidateKey(candidate);
  state.selectedCandidateKeys.delete(key);
  state.multiPathSelections.delete(key);
  // 未選取就不留日期。
  for (const segment of candidatePlanningSegments(candidate, task)) if (!segment.fixedDate) state.candidatePlanDates.set(segment.key, new Set());
  closeDateCalendar();
  // 只取消勾選，停留在目前看的週課表，不切回自己的課表。
  renderAll();
}

function bindEvents() {
  $("teacherSelectSearch").addEventListener("input", (event) => {
    state.currentTeacherSearch = event.target.value;
    const search = state.currentTeacherSearch.trim();
    if (search) {
      const match = availableTeachers().find((teacher) => teacher.name.includes(search) || teacher.code.includes(search));
      if (match) {
        state.currentTeacherCode = match.code;
        state.boardTeacherCode = match.code;
        state.activeTaskId = "";
        state.selectedCandidateKeys.clear();
        state.multiPathSelections.clear();
        refreshTasks();
      }
    }
    populateControls();
    renderAll();
  });
  $("teacherSelect").addEventListener("change", (event) => {
    state.currentTeacherCode = event.target.value;
    state.boardTeacherCode = state.currentTeacherCode;
    state.activeTaskId = "";
    // 從搜尋結果選定後就收合：清掉搜尋字，回到一般下拉選單。
    if (state.currentTeacherSearch) {
      state.currentTeacherSearch = "";
      populateControls();
    }
    state.selectedCandidateKeys.clear();
    state.multiPathSelections.clear();
    syncSaturdayColumn();
    refreshTasks();
    saveDraft();
  });
  $("unlockAllTeachersButton").addEventListener("click", () => {
    const dialog = $("teacherUnlockDialog");
    $("teacherUnlockPassword").value = "";
    $("teacherUnlockMessage").textContent = "";
    if (typeof dialog.showModal === "function") dialog.showModal();
  });
  $("teacherUnlockForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (event.submitter?.value === "cancel") {
      $("teacherUnlockDialog").close();
      return;
    }
    const password = $("teacherUnlockPassword").value;
    try {
      if (await sha256Hex(password) !== SCHOOL_CONFIG.unlockPasswordDigest) {
        $("teacherUnlockMessage").textContent = "密碼錯誤";
        $("teacherUnlockPassword").select();
        return;
      }
      state.allTeachersUnlocked = true;
      $("teacherUnlockDialog").close();
      populateControls();
      state.teacherFilter = candidateTeacherCodes();
      state.candidateSearchCache.clear();
      state.multiSearchCache.clear();
      refreshTasks();
    } catch (error) {
      $("teacherUnlockMessage").textContent = `無法開啟：${error.message}`;
    }
  });
  const validDateValue = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number(value.slice(0, 4)) >= 2000;
  const autoApplyDateRange = (resetEnd = false) => {
    const startDate = $("startDate");
    const endDate = $("endDate");
    if (!validDateValue(startDate.value)) return;
    // 只有在剛選起始日（或結束日留白）時才自動帶入結束日。
    // 使用者編輯結束日時絕不覆寫輸入值：原生日期欄逐段輸入時會先出現不完整或較早的日期，覆寫會讓結束日永遠改不了。
    if (resetEnd && (!validDateValue(endDate.value) || endDate.value < startDate.value)) endDate.value = startDate.value;
    endDate.min = startDate.value;
    if (!validDateValue(endDate.value)) return;
    applyRange();
  };
  // 日期欄一律只用頁內日曆：欄位設成唯讀，瀏覽器（含 iPad）就不會再跳出自己的原生選單，不會同時出現兩種。
  for (const id of ["startDate", "endDate"]) {
    const input = $(id);
    input.addEventListener("click", () => openDateCalendar(input));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openDateCalendar(input); }
    });
  }
  $("startDate").addEventListener("change", () => autoApplyDateRange(true));
  // The change event object is truthy; do not pass it as autoApplyDateRange's resetEnd flag.
  $("endDate").addEventListener("change", () => autoApplyDateRange(false));
  $("startPeriod").addEventListener("change", () => autoApplyDateRange(false));
  $("endPeriod").addEventListener("change", () => autoApplyDateRange(false));
  const returnToBoard = returnToMainBoard;
  $("bottomBackButton").addEventListener("click", returnToBoard);
  $("downloadAskImageButton").addEventListener("click", downloadAskImage);
  $("showAllAskButton").addEventListener("click", showAllAskings);
  document.addEventListener("click", (event) => {
    if (!event.target.closest("#weekTabs, #taskWeekTabs")) return;
    const tab = event.target.closest("[data-week-start]");
    if (!tab) return;
    state.activeWeekStart = tab.dataset.weekStart;
    renderAll();
  });
  // 「開放與其他課程調課」：輔導課／週六課預設只和同類互調，一鍵開放後可跨類（偏好存在瀏覽器）。
  // ponytail: 直接改共用的 SCHOOL_CONFIG（單頁單人使用，沒有併發問題）；之後若要多學校並存再改成參數傳入。
  try { SCHOOL_CONFIG.allowMixedSwap = localStorage.getItem("timetable-swap-mixed-swap") === "on"; } catch { /* optional storage */ }
  $("allowMixedSwap").checked = Boolean(SCHOOL_CONFIG.allowMixedSwap);
  $("allowMixedSwap").addEventListener("change", (event) => {
    SCHOOL_CONFIG.allowMixedSwap = event.target.checked;
    try { localStorage.setItem("timetable-swap-mixed-swap", event.target.checked ? "on" : "off"); } catch { /* optional storage */ }
    state.candidateSearchCache.clear();
    state.multiSearchCache.clear();
    state.selectedCandidateKeys.clear();
    if (state.model) renderAll();
  });
  $("filterModes").addEventListener("change", (event) => {
    if (!event.target.matches("[data-mode]")) return;
    const activeProposal = activeTask() ? getTaskProposal(activeTask().id) : null;
    const nextType = { exchange: "調課", substitute: "代課", mutual: "互代", multi: "多角調" }[event.target.dataset.mode];
    if (activeProposal?.status === "confirmed") {
      // 已確認方案需先撤回才可更換處理方式。
      syncModeControls(activeProposal);
      return;
    }
    // 先記下新的處理方式，再退回舊方案；退回時的重新繪製會依 state 同步單選鈕。
    state.showSwap = $("modeExchange").checked;
    state.showSubstitute = $("modeSubstitute").checked;
    state.showMutual = $("modeMutual").checked;
    state.showMulti = $("modeMulti").checked;
    if (activeProposal?.status === "confirming" && proposalCandidates(activeProposal)[0]?.type !== nextType) {
      // 規格 6：黃色方案改用其他處理方式時，原方案標記取消、課務回到紅色，歷程保留。
      updateProposal(activeProposal.id, "reverted", `更換處理方式為${nextType}`);
    }
    state.selectedCandidateKeys.clear();
    state.multiPathSelections.clear();
    state.candidateSearchCache.clear();
    state.teacherFilter = state.showSubstitute
      ? substituteTeacherCodes(activeTask())
      : candidateTeacherCodes();
    renderAll();
  });
  $("multiAngleFilter").addEventListener("change", (event) => {
    state.multiAngleFilter = event.target.value;
    state.selectedCandidateKeys.clear();
    state.multiPathSelections.clear();
    $("multiSummary").textContent = "正在計算可行的多角調組合…";
    scheduleMultiAngleRender();
  });
  $("teacherFilter").addEventListener("change", (event) => {
    if (!event.target.matches("[data-teacher-filter]")) return;
    const code = event.target.dataset.teacherFilter;
    if (event.target.checked) state.teacherFilter.add(code); else state.teacherFilter.delete(code);
    renderAll();
  });
  $("clearTeacherFilter").addEventListener("click", () => {
    state.teacherFilter.clear();
    renderAll();
  });
  $("selectAllTeacherFilter").addEventListener("click", () => {
    state.teacherFilter = state.showSubstitute
      ? substituteTeacherCodes(activeTask())
      : candidateTeacherCodes();
    renderAll();
  });
  $("teacherFilterSearch").addEventListener("input", (event) => {
    setTeacherSearch(event.target.value);
    const poolSearch = $("substituteTeacherSearch");
    if (poolSearch) poolSearch.value = state.teacherFilterSearch;
  });
  $("exchangeDayFilter").addEventListener("change", (event) => {
    if (!event.target.matches("[data-exchange-day]")) return;
    const day = event.target.dataset.exchangeDay;
    state.exchangeDayOverrides.add(day);
    if (event.target.checked) state.exchangeDays.add(day); else state.exchangeDays.delete(day);
    renderAll();
  });
  // 紅色外框（調課衝堂）：點選後顯示「改為此節」；按下後放棄原本已確認的調課（退回待處理），改為目前這個。
  document.addEventListener("click", (event) => {
    const switchButton = event.target.closest("[data-switch-proposal]");
    if (switchButton) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const task = activeTask();
      const proposal = task ? getTaskProposal(task.id) : null;
      const candidates = proposal ? proposalCandidates(proposal) : visibleCandidates();
      const candidate = candidates.find((item) => candidateKey(item) === switchButton.dataset.switchCandidateKey);
      state.conflictOpenKey = "";
      updateProposal(switchButton.dataset.switchProposal, "reverted", "改為其他課務的調課");
      if (task && candidate) {
        state.activeTaskId = task.id;
        state.selectedCandidateKeys.clear();
        state.selectedCandidateKeys.add(candidateKey(candidate));
        if (candidate.teacher?.code) state.boardTeacherCode = proposalBoardTeacherCode({ status: "confirmed", candidates: [candidate], finalCandidateIndex: 0 });
        renderAll();
        promptPlanDate(candidate, task);
      }
      return;
    }
    const pickedOption = event.target.closest(".board-option:not(.conflict)");
    if (pickedOption && event.target.closest("#weeklyBoard, #taskWeeklyBoard")) {
      const input = pickedOption.querySelector("input[data-candidate-key]");
      const task = activeTask();
      // 以內部的選取狀態判斷：click 發生時瀏覽器已先切換 input.checked，不能拿來當「原本是否已選」。
      if (input && state.selectedCandidateKeys.has(input.dataset.candidateKey) && !input.disabled && task) {
        const proposal = getTaskProposal(task.id);
        const candidates = proposal ? proposalCandidates(proposal) : visibleCandidates();
        const candidate = candidates.find((item) => candidateKey(item) === input.dataset.candidateKey);
        const hasDates = candidate && candidatePlanningSegments(candidate, task).some((item) => !item.fixedDate && segmentDateOptions(item, task).length > 0);
        if (hasDates) {
          event.preventDefault();
          event.stopImmediatePropagation();
          // 三種狀態：選取（點一次）→ 選取＋日期（再點開選單並選日期；點選單外面維持僅選取）→ 未選取。
          // 日期選單開著時再點課程，等同按選單內的「取消選取」。
          if ($("dateCalendar")?.dataset.candidateKey === input.dataset.candidateKey) cancelCandidateSelection(candidate, task);
          else promptPlanDate(candidate, task);
          return;
        }
      }
    }
    const dateButton = event.target.closest("[data-change-date]");
    if (dateButton) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const task = activeTask();
      const proposal = task ? getTaskProposal(task.id) : null;
      const candidates = proposal ? proposalCandidates(proposal) : visibleCandidates();
      const candidate = candidates.find((item) => candidateKey(item) === dateButton.dataset.changeDate);
      state.conflictOpenKey = "";
      if (task && candidate) {
        state.selectedCandidateKeys.clear();
        state.selectedCandidateKeys.add(candidateKey(candidate));
        renderAll();
        promptPlanDate(candidate, task);
      }
      return;
    }
    const conflictOption = event.target.closest(".board-option.conflict");
    if (conflictOption && event.target.closest("#weeklyBoard, #taskWeeklyBoard")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const key = conflictOption.dataset.conflictKey;
      state.conflictOpenKey = state.conflictOpenKey === key ? "" : key;
      renderAll();
    }
  }, true);
  document.addEventListener("change", (event) => {
    if (!event.target.closest("#weeklyBoard, #taskWeeklyBoard")) return;
    const checkbox = event.target.closest("[data-candidate-index]");
    if (!checkbox) return;
    const task = activeTask();
    const proposal = task ? getTaskProposal(task.id) : null;
    const candidates = proposal ? proposalCandidates(proposal) : visibleCandidates();
    // 週課表上的序號是「目前顯示清單」的位置，可能與方案陣列不同；以候選鍵對應最可靠。
    const candidate = candidates.find((item) => candidateKey(item) === checkbox.dataset.candidateKey) ?? candidates[Number(checkbox.dataset.candidateIndex)];
    if (!candidate) return;
    const key = candidateKey(candidate);
    if (proposal?.status === "confirmed") {
      // 已確認方案只能查看或撤回，不能在格子上改勾選。
      renderAll();
      return;
    }
    if (proposal?.status === "confirming") {
      // 待確認：點課程就是選日期，已選的課程再點一次會重新跳出日期選單（不取消選取）。
      state.selectedCandidateKeys.clear();
      state.selectedCandidateKeys.add(key);
      if (candidate.teacher?.code) state.boardTeacherCode = proposalBoardTeacherCode({ status: "confirmed", candidates: [candidate], finalCandidateIndex: 0 });
      renderAll();
      // 待確認（黃色）的方案還沒選日期：點一下就直接開日期選單。
      if (candidateNeedsDate(candidate, task)) promptPlanDate(candidate, task);
      return;
    }
    if (checkbox.checked) {
      // 待詢問課務一次只處理一個方案；多角調一次只建一條鏈（勾選後週課表換成下一位老師的）。
      if (proposal?.status === "confirming" || candidate.type === "多角調") state.selectedCandidateKeys.clear();
      if (candidate.type === "多角調") setMultiPath(candidate, []);
      state.selectedCandidateKeys.add(key);
      if (proposal?.status === "confirming" && candidate.teacher?.code) state.boardTeacherCode = proposalBoardTeacherCode({ status: "confirmed", candidates: [candidate], finalCandidateIndex: 0 });
    } else {
      state.selectedCandidateKeys.delete(key);
      state.multiPathSelections.delete(key);
      if (proposal?.status === "confirming" && !state.selectedCandidateKeys.size) state.boardTeacherCode = state.currentTeacherCode;
    }
    renderAll();
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest("#weeklyBoard, #taskWeeklyBoard")) return;
    if (event.target.closest("[data-candidate-index], .board-option")) return;
    const cell = event.target.closest("[data-task-id]");
    if (!cell) return;
    const task = getTask(cell.dataset.taskId);
    if (!task) return;
    const proposal = getTaskProposal(task.id);
    state.activeTaskId = task.id;
    if (!proposal) {
      // 規格 6：紅色課務預設開啟調課。
      state.showSwap = true;
      state.showSubstitute = false;
      state.showMutual = false;
      state.showMulti = false;
    }
    syncModeControls(proposal);
    state.candidateSearchCache.clear();
    state.boardTeacherCode = proposalBoardTeacherCode(proposal);
    state.teacherFilter = state.showSubstitute
      ? substituteTeacherCodes(task)
      : candidateTeacherCodes();
    state.activeWeekStart = weekStartForDate(task.date);
    state.selectedCandidateKeys.clear();
    // 待確認課務不自動選取方案；由使用者點選對應課後再跳出日期選單。
    state.candidatePlanDates.clear();
    state.multiPathSelections.clear();
    renderAll();
    $("taskView")?.focus({ preventScroll: true });
    document.querySelector(`#weeklyBoard [data-task-id="${CSS.escape(task.id)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  // 多角調：建鏈時選下一層／最後一層複選／退回某一層；確認時選最後一層選項、記錄失敗。
  document.addEventListener("click", (event) => {
    const build = multiBuild();
    const node = event.target.closest("[data-multi-node]");
    const final = event.target.closest("[data-multi-final]");
    const back = event.target.closest("[data-multi-back]");
    if (build && node) {
      // 手機沒有「移過去」：點第一下先畫預覽箭頭，再點一次才進入下一層。
      if (!canHoverPreview() && chainPreviewKey !== node.dataset.multiNode) {
        previewChainOption(node.dataset.multiNode);
        return;
      }
      chainPreviewKey = "";
      setMultiPath(build.root, [...multiPathFor(build.root), node.dataset.multiNode]);
      renderAll();
      return;
    }
    if (build && final) {
      const picks = new Set(build.picks);
      if (picks.has(final.dataset.multiFinal)) picks.delete(final.dataset.multiFinal); else picks.add(final.dataset.multiFinal);
      state.multiPathSelections.set(`${multiRootKey(build.root)}#final`, [...picks]);
      renderAll();
      return;
    }
    if (build && back) {
      chainPreviewKey = "";
      const depth = Number(back.dataset.multiBack);
      if (depth < 0) state.selectedCandidateKeys.delete(candidateKey(build.root)); // 「我」：取消這條鏈，回到自己的課表
      else setMultiPath(build.root, multiPathFor(build.root).slice(0, depth));
      renderAll();
      return;
    }
    const pick = event.target.closest("[data-chain-pick]");
    if (pick) {
      const proposal = activeTask() ? getTaskProposal(activeTask().id) : null;
      // 倒數第二位：可複選他願意換的最後一層選項
      const key = pick.dataset.chainPick;
      if (state.selectedCandidateKeys.has(key)) state.selectedCandidateKeys.delete(key); else state.selectedCandidateKeys.add(key);
      renderAll();
      return;
    }
    const chainProposal = activeTask() ? getTaskProposal(activeTask().id) : null;
    const focus = event.target.closest("[data-chain-focus], [data-chain-cell]");
    if (focus && chainProposal) {
      const key = focus.dataset.chainFocus ?? focus.dataset.chainCell;
      state.chainFocus = { taskId: chainProposal.targetTaskId, key };
      state.selectedCandidateKeys.clear();
      renderAll();
      // 已同意的老師：點他的格子就是設定日期。
      if (focus.dataset.chainCell && multiChainProgress(chainProposal).agreed.has(key)) promptChainLegDates(chainProposal, key);
      else if (focus.dataset.chainFocus) [...document.querySelectorAll("[data-chain-focus]")].find((item) => item.dataset.chainFocus === key)?.focus({ preventScroll: true });
      return;
    }
    const dateButton = event.target.closest("[data-chain-date]");
    if (dateButton && chainProposal) {
      promptChainLegDates(chainProposal, dateButton.dataset.chainDate);
      return;
    }
    const onlyDate = event.target.closest("[data-chain-date-only]");
    if (onlyDate && chainProposal) {
      setChainLegDates(chainProposal, onlyDate.dataset.chainDateOnly, [onlyDate.dataset.date]);
      saveDraft();
      renderAll();
      return;
    }
    if (event.target.closest("[data-chain-undo]")) {
      if (chainProposal) undoChainLayer(chainProposal, chainProgressOf(chainProposal).focusKey);
      return;
    }
    if (event.target.closest("[data-chain-ask-open]")) {
      state.chainAskTaskId = activeTask()?.id ?? "";
      renderAll();
      return;
    }
    if (event.target.closest("[data-chain-ask-exit]")) {
      state.chainAskTaskId = "";
      state.boardTeacherCode = state.currentTeacherCode;
      renderAll();
      return;
    }
    if (event.target.closest("[data-chain-fail]")) {
      removeProposalOption("記錄失敗", document.querySelector("[data-chain-fail-reason]")?.value.trim() || "未填寫原因");
    }
  });
  // 建鏈時滑鼠移到候選、或用鍵盤選到候選，就畫出「選這堂會怎麼換」的預覽箭頭。
  const previewFrom = (event) => {
    const option = event.target.closest?.(".multi-build-option");
    previewChainOption(option ? option.dataset.multiNode ?? option.dataset.multiFinal : "");
  };
  document.addEventListener("mouseover", (event) => { if (canHoverPreview()) previewFrom(event); });
  // 手機點擊也會觸發 focus：只有鍵盤選到（:focus-visible）才預覽，否則會吃掉「點第一下預覽」。
  document.addEventListener("focusin", (event) => { if (canHoverPreview() || event.target.matches?.(":focus-visible")) previewFrom(event); });
  document.addEventListener("keydown", (event) => {
    if (!event.target.closest("#weeklyBoard, #taskWeeklyBoard") || event.target.closest("[data-candidate-index], .board-option")) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    const cell = event.target.closest("[data-task-id]");
    if (!cell) return;
    event.preventDefault();
    cell.click();
  });
  $("candidateList").addEventListener("click", (event) => {
    const failOption = event.target.closest("[data-fail-option]");
    if (failOption) {
      removeProposalOption("記錄失敗", failOption.closest(".candidate-card")?.querySelector("[data-fail-reason]")?.value.trim() || "未填寫原因");
      return;
    }
    const remove = event.target.closest("[data-remove-candidate]");
    if (remove) {
      state.selectedCandidateKeys.delete(remove.dataset.removeCandidate);
      state.multiPathSelections.delete(remove.dataset.removeCandidate);
      renderAll();
      return;
    }
    const reportSchool = event.target.closest("[data-report-school]");
    if (reportSchool) {
      const proposal = state.proposals.find((item) => item.id === reportSchool.dataset.reportSchool);
      const candidate = proposal && proposalCandidates(proposal)[Number(reportSchool.dataset.candidateIndex)];
      if (!proposal || !candidate?.schoolAssignment) return;
      const input = document.querySelector(`[data-report-input="${CSS.escape(proposal.id)}"]`);
      const query = input?.value.trim() ?? "";
      if (!query) {
        $("dataStatus").textContent = "請先輸入實際代課教師姓名或代碼。";
        input?.focus();
        return;
      }
      const exact = state.model.teachers.filter((teacher) => teacher.name === query || teacher.code === query);
      const matches = exact.length ? exact : state.model.teachers.filter((teacher) => teacher.name.includes(query) || teacher.code.includes(query));
      if (matches.length !== 1) {
        $("dataStatus").textContent = matches.length ? `找到 ${matches.length} 位教師，請輸入更完整的姓名。` : "找不到符合的教師。";
        return;
      }
      candidate.assignedTeacher = { code: matches[0].code, name: matches[0].name };
      proposal.events ??= [];
      const eventRecord = { proposalId: proposal.id, action: `回報實際代課教師：${matches[0].name}`, at: new Date().toISOString() };
      proposal.events.push(eventRecord);
      state.events.unshift(eventRecord);
      saveDraft();
      renderAll();
      return;
    }
    const revert = event.target.closest("[data-revert-proposal]");
    if (revert) updateProposal(revert.dataset.revertProposal, "reverted");
  });
  $("saveSelectionButton").addEventListener("click", () => {
    const task = activeTask();
    const proposal = task ? getTaskProposal(task.id) : null;
    if (!proposal) return saveSelection();
    if (proposal.status === "confirmed") return updateProposal(proposal.id, "reverted");
    const candidates = proposalCandidates(proposal);
    const chainProgress = isMultiProposal(proposal) ? chainProgressOf(proposal) : null;
    if (chainProgress?.current) return confirmChainLayer(proposal);
    const chosenIndex = candidates.findIndex((candidate) => state.selectedCandidateKeys.has(candidateKey(candidate)));
    const selectedIndex = chainProgress ? chainProgress.pickIndex : candidates.length === 1 ? 0 : chosenIndex;
    if (selectedIndex < 0) return;
    const pick = candidates[selectedIndex];
    if (!planDatesComplete(pick, task)) return promptPlanDate(pick, task);
    updateProposal(proposal.id, "confirmed", "", selectedIndex);
  });
  $("taskHistory").addEventListener("click", (event) => {
    const revertButton = event.target.closest("[data-revert-proposal]");
    if (revertButton) updateProposal(revertButton.dataset.revertProposal, "reverted");
    const restoreButton = event.target.closest("[data-restore-branch]");
    if (restoreButton) restoreMultiBranch(restoreButton.dataset.restoreBranch);
  });
  // ponytail: Site browsers do not support window.confirm(); 第一次按只進入「再按一次確認」狀態，4 秒內再按才執行。
  let resetArmed = 0;
  $("resetAdjustmentButton").addEventListener("click", (event) => {
    const button = event.currentTarget;
    if (!resetArmed) {
      button.textContent = "再按一次確認重新調課";
      resetArmed = window.setTimeout(() => { resetArmed = 0; button.textContent = "重新調課"; }, 4000);
      return;
    }
    window.clearTimeout(resetArmed);
    resetArmed = 0;
    button.textContent = "重新調課";
    resetAdjustment();
  });
  $("exportArrangementButton").addEventListener("click", exportArrangement);
  setupBugReport({
    siteEmail: SCHOOL_CONFIG.bugReportEmail ?? "",
    version: `${document.lastModified}／課表 ${snapshotId(state.model?.snapshot) ?? ""}`,
    save: downloadBlob,
    getContext: () => {
      const task = activeTask();
      return [
        `教師代碼：${state.currentTeacherCode.startsWith("ext-") ? "外聘教師" : state.currentTeacherCode}`, // ext- 代碼含姓名
        `日期範圍：${state.startDate || "未設定"}～${state.endDate || "未設定"}`,
        `畫面：${state.officeView ? "全局視角" : "我的週課表"}，週 ${state.activeWeekStart || ""}`,
        task ? `課務：${task.date} 第 ${task.lesson.period} 節 ${task.lesson.classCode ?? ""} ${maskTeacherNames(state.model, task.lesson.course)}` : "課務：未開啟", // 不放教師姓名（協同名單、課名夾帶的姓名）
        `處理方式：${[...document.querySelectorAll("[data-mode]")].filter((input) => input.checked).map((input) => input.dataset.mode).join("、") || "無"}`,
        `狀態訊息：${$("dataStatus")?.textContent ?? ""}`,
      ];
    },
    getArrangement: () => JSON.stringify(arrangementState()),
  });
  $("importArrangementButton").addEventListener("click", () => $("arrangementFileInput").click());
  $("arrangementFileInput").addEventListener("change", (event) => {
    const [file] = event.target.files;
    event.target.value = "";
    if (file) importArrangement(file);
  });
  initStatusToast();
  $("officeViewButton").addEventListener("click", toggleOfficeView);
  initColorBlindMode();
  $("downloadWeekImageButton").addEventListener("click", async () => {
    const button = $("downloadWeekImageButton");
    const weekStart = state.activeWeekStart || weekStarts()[0];
    if (!weekStart) return;
    button.disabled = true;
    try {
      const { blob, name } = await renderViewWeek(weekStart);
      reportDownload(await downloadBlob(blob, name), "已下載本週圖片。");
    } catch (error) {
      $("dataStatus").textContent = `圖片產生失敗：${error.message}`;
    } finally {
      button.disabled = false;
    }
  });
  $("downloadAllImagesButton").addEventListener("click", async () => {
    const button = $("downloadAllImagesButton");
    button.disabled = true;
    try { await downloadAllWeekImages(); }
    catch (error) { $("dataStatus").textContent = `ZIP 產生失敗：${error.message}`; }
    finally { button.disabled = false; }
  });
}

// 開啟已保存方案時，處理方式同步為方案的類型；已確認方案鎖定處理方式。
function syncModeControls(proposal) {
  const type = proposal ? proposalCandidates(proposal)[0]?.type : "";
  const mode = { 調課: "exchange", 代課: "substitute", 互代: "mutual", 多角調: "multi" }[type];
  if (mode) {
    state.showSwap = mode === "exchange";
    state.showSubstitute = mode === "substitute";
    state.showMutual = mode === "mutual";
    state.showMulti = mode === "multi";
  }
  const inputs = { exchange: "modeExchange", substitute: "modeSubstitute", mutual: "modeMutual", multi: "modeMulti" };
  const flags = { exchange: state.showSwap, substitute: state.showSubstitute, mutual: state.showMutual, multi: state.showMulti };
  for (const [key, id] of Object.entries(inputs)) {
    const input = $(id);
    if (!input) continue;
    input.checked = flags[key];
    input.disabled = proposal?.status === "confirmed";
  }
}

function configureProcessingModeControl() {
  document.querySelectorAll('#filterModes [data-mode]').forEach((input) => {
    input.type = 'radio';
    input.name = 'processingMode';
  });
  const hint = document.querySelector('#filterModes + .filter-hint');
  if (hint) hint.textContent = '一堂課只能選一種處理方式；選擇後才顯示該方式的可行方案。';
}

async function start() {
  try {
    document.title = SCHOOL_CONFIG.siteTitle;
    document.querySelector(".site-header h1").textContent = SCHOOL_CONFIG.siteTitle;
    document.querySelector(".site-footer span:not(.site-credit)").textContent = SCHOOL_CONFIG.footerNote; // 學校名稱已在標題，頁尾只寫備註
    mountTaskView();
    // 真實課表放 schedules.local.json（已被 .gitignore 排除，不會進 repo）；沒有就用公開的範本 schedules.json。
    // 有些主機對找不到的檔案回傳首頁（200），所以不看狀態碼，解析不出 JSON 就當作沒有。
    const local = await fetch("./schedules.local.json", { cache: "no-store" }).then((response) => response.json()).catch(() => null);
    const raw = local ?? await (await fetch("./schedules.json", { cache: "no-store" })).json();
    installScheduleData(raw);
    state.currentTeacherCode = state.model.teachers.some((teacher) => teacher.code === DEFAULT_TEACHER_CODE) ? DEFAULT_TEACHER_CODE : state.model.teachers[0]?.code ?? "";
    state.startDate = "";
    state.endDate = "";
    state.exchangeDays = new Set(DEFAULT_EXCHANGE_DAYS);
    state.exchangeDayOverrides.clear();
    populateControls();
    configureProcessingModeControl();
    bindEvents();
    refreshTasks();
    updateScheduleSummary();
    if (restoreLocalArrangement()) $("dataStatus").textContent = "已恢復上次的安排。";
  } catch (error) {
    $("dataStatus").textContent = `課表載入失敗：${error.message}`;
    $("snapshotBadge").textContent = "資料載入失敗";
  }
}

// 有設進入密碼就先過密碼，再載入課表。
passSiteGate().then(start);
