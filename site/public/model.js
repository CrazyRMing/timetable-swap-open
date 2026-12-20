import { SCHOOL_CONFIG } from "./school-config.js";
const CHINESE_NUMBERS = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

const PERIOD_RE = /第([一二三四五六七八九]+)節/;
// 跑班（跨班選修）判斷：語言類選修全年級通用；其餘依「入學年」課程計畫分年級判斷，不可混用。
// 入學年與年級的對應是通則：n 學年度的課表，高一用 n 入學的課程計畫、高二用 n-1、高三用 n-2（同一批學生三年用同一套計畫）。
// 例：115 學年度 → 高一＝115 入學、高二＝114 入學、高三＝113 入學。見 planEntryYear()。
// 「班級碼第一碼 4／5／6 ＝ 高一／高二／高三」則是原型學校專屬的班級編碼，其他學校需自行設定（見 gradeForClassCode()）。
// 來源：原型學校 113／114／115 學年度選課輔導手冊（普高版「多元選修」表、技高版「彈性學習時間」開設表），
// 並與本學期實際課表比對：確認這些課在課表上是同一時段並排開設（跨班分組上課）。
// 不算跑班：彈性課程1／2／3（各班各自的老師）、實驗班／體育班各自的選修（科學探索講堂、APCS 等）、單一班級內的專業科目分組。
// 學校專屬：班級碼第一碼對應年級，設定在 school-config.js 的 gradeByClassPrefix。
export const GRADE_BY_CLASS_PREFIX = SCHOOL_CONFIG.gradeByClassPrefix;
export function gradeForClassCode(classCode) {
  return GRADE_BY_CLASS_PREFIX[String(classCode ?? "").trim().charAt(0)] ?? null;
}
// 通則：某學年度某年級要用哪一個入學年的課程計畫。
export function planEntryYear(termYear, grade) {
  const year = Number(termYear);
  if (!Number.isInteger(year) || ![1, 2, 3].includes(grade)) return null;
  return year - (grade - 1);
}

const RUNNING_RE = /跑班|本土語|客語|閩南語|臺語|台語|原住民語|原民語|族語|台灣手語|臺灣手語|多元選修|(?:^|\s)社團(?:\s|$)/;
const VOCATIONAL_ELECTIVES = SCHOOL_CONFIG.runningCoursesAllGrades; // 見 school-config.js
const RUNNING_BY_GRADE = SCHOOL_CONFIG.runningCoursesByGrade; // 見 school-config.js
const RUNNING_GRADE_RE = Object.fromEntries(Object.entries(RUNNING_BY_GRADE).map(([grade, names]) => [grade, new RegExp(`^(?:${[...names, ...VOCATIONAL_ELECTIVES].join("|")})$`)]));

export const DAY_ORDER = ["一", "二", "三", "四", "五", "六"];
export const VISIBLE_DAYS = ["一", "二", "三", "四", "五", "六"];
export const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];

export function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

export function parsePeriodNumber(value) {
  const match = PERIOD_RE.exec(clean(value));
  return match ? CHINESE_NUMBERS[match[1]] ?? null : null;
}

// 找老師可打多位（頓號、逗號或空白分隔，任一符合即列出）；沒打字＝全部符合。
export function teacherSearchTerms(search) {
  return String(search ?? "").split(/[、，,\s]+/).filter(Boolean);
}

export function matchesTeacherSearch(teacher, search) {
  const terms = teacherSearchTerms(search);
  return !terms.length || terms.some((term) => String(teacher?.name ?? "").includes(term) || String(teacher?.code ?? "").includes(term));
}

export function splitLabel(value) {
  const [code = "", ...rest] = clean(value).split("｜");
  return { code: clean(code), label: clean(rest.join("｜")) || clean(code) };
}

export function isRunningCourse(course, mark = "", classCode = "") {
  // 沒有班號＝分組或合班課（多元選修、本土語、社團、「音122:222」這類代碼），學生來自不同班，只能代課。
  if (!String(classCode ?? "").trim()) return true;
  if (RUNNING_RE.test(`${course} ${mark}`)) return true;
  const gradeRe = RUNNING_GRADE_RE[String(classCode ?? "").trim().charAt(0)];
  return Boolean(gradeRe && gradeRe.test(clean(course).replace(/\s+/g, " ")));
}

export function slotKey(...parts) {
  return parts.join("|");
}

function pushMap(map, key, value) {
  const values = map.get(key) ?? [];
  values.push(value);
  map.set(key, values);
}

function findCodeByName(map, name) {
  const wanted = clean(name);
  if (!wanted) return "";
  return map.get(wanted) ?? "";
}

function findClassCode(classesByCode, classesByLabel, value) {
  const wanted = clean(value);
  if (!wanted) return "";
  if (classesByCode.has(wanted)) return wanted;
  return classesByLabel.get(wanted) ?? "";
}

function makeLesson(fields) {
  return {
    id: [fields.classCode, fields.teacherCode, fields.day, fields.period, fields.course, fields.weekType, fields.date].join("|"),
    classCode: fields.classCode,
    classLabel: fields.classLabel,
    teacherCode: fields.teacherCode,
    teacherName: fields.teacherName,
    course: fields.course,
    mark: fields.mark,
    day: fields.day,
    period: fields.period,
    week: fields.week,
    weekType: fields.weekType,
    date: fields.date,
    running: isRunningCourse(fields.course, fields.mark, fields.classCode),
    source: fields.source,
  };
}

const ROOM_RE = /教室|圖書館|體育館|操場|實驗室|禮堂|會議室|活動中心/;

function splitCourseToken(token) {
  const match = /^(.*?)\((代|兼)\)$/.exec(clean(token));
  return match ? { name: clean(match[1]), mark: match[2] } : { name: clean(token), mark: "" };
}

function editDistanceOne(a, b) {
  if (a.length !== b.length || a === b) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i] && (diff += 1) > 1) return false;
  return diff === 1;
}

// 來源網站把「同一格並排的多門課」攤平成教師欄：[教師, 教室, 另一門課名, 教師, 教室…]。
// 這裡還原成「課／教師／教室」，教師欄只留真人。
function expandClassCell(entries, { courseNames, teacherCodeByName }) {
  const list = (entries ?? []).filter((entry) => clean(entry.course) || clean(entry.teacher));
  const needsExpand = list.some((entry) => {
    const token = clean(entry.teacher);
    return token && !teacherCodeByName.has(token) && (ROOM_RE.test(token) || courseNames.has(splitCourseToken(token).name));
  });
  if (!needsExpand) return list.map((entry) => ({ entry, course: clean(entry.course), teacherName: clean(entry.teacher), mark: clean(entry.mark), room: "" }));
  const groups = [{ course: clean(list[0]?.course), mark: clean(list[0]?.mark), room: "", teachers: [] }];
  for (const entry of list) {
    const token = clean(entry.teacher);
    if (!token) continue;
    const current = groups[groups.length - 1];
    if (ROOM_RE.test(token) && !teacherCodeByName.has(token)) {
      current.room = token;
      continue;
    }
    const asCourse = splitCourseToken(token);
    if (!teacherCodeByName.has(token) && courseNames.has(asCourse.name)) {
      groups.push({ course: asCourse.name, mark: asCourse.mark, room: "", teachers: [] });
      continue;
    }
    current.teachers.push({ entry, name: token });
  }
  const out = [];
  for (const group of groups) {
    if (!group.course) continue;
    if (!group.teachers.length) {
      // 班級端沒有寫出這門課的教師；保留課程，教師由教師端課表補上。
      out.push({ entry: list[0], course: group.course, teacherName: "", mark: group.mark, room: group.room });
      continue;
    }
    for (const { entry, name } of group.teachers) out.push({ entry, course: group.course, teacherName: name, mark: group.mark || clean(entry.mark), room: group.room });
  }
  return out;
}

// 第八節（輔導課）來源把「每週都上」寫成單週＋雙週兩筆相同的課；兩週內容完全相同就合併成每週一筆，不分單雙週。
// 單雙週真的輪流上不同課的格子（兩週內容不同）維持原樣。
function collapseIdenticalWeekPairs(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const week = normalizeWeekType(item.weekType);
    if (!week) continue;
    const key = keyOf(item);
    const group = groups.get(key) ?? { odd: [], even: [] };
    group[week].push(item);
    groups.set(key, group);
  }
  const drop = new Set();
  const cleared = new Set();
  for (const group of groups.values()) {
    if (!group.odd.length || !group.even.length) continue;
    for (const item of group.even) drop.add(item);
    for (const item of group.odd) cleared.add(item);
  }
  if (!drop.size) return items;
  return items.filter((item) => !drop.has(item)).map((item) => (cleared.has(item) ? { ...item, weekType: "", week: "", mark: /^(單週|雙週)$/.test(clean(item.mark)) ? "" : item.mark } : item));
}

// 單雙週可寫在 weekType，也可照資料格式說明寫在 mark（「單週」／「雙週」）。一進來就統一成 weekType，之後的合併、去重才看得到。
function withEntryWeekTypes(item) {
  const week = (entry) => clean(entry.weekType) || (/^(單週|雙週)$/.test(clean(entry.mark)) ? clean(entry.mark) : "");
  const days = item?.schedule?.days;
  if (!Array.isArray(days)) return item;
  return { ...item, schedule: { ...item.schedule, days: days.map((day) => ({ ...day, periods: (day.periods ?? []).map((p) => ({ ...p, entries: (p.entries ?? []).map((entry) => ({ ...entry, weekType: week(entry) })) })) })) } };
}

export function normalizeScheduleData(raw) {
  const classes = Array.isArray(raw?.classes) ? raw.classes.map(withEntryWeekTypes) : [];
  const teachers = Array.isArray(raw?.teachers) ? raw.teachers.map(withEntryWeekTypes) : [];
  const classesByCode = new Map();
  const classesByLabel = new Map();
  const teachersByCode = new Map();
  const teacherCodeByName = new Map();

  for (const item of classes) {
    const label = splitLabel(item.label);
    const record = { code: label.code || clean(item.code), label: label.label, raw: item };
    classesByCode.set(record.code, record);
    classesByLabel.set(record.label, record.code);
  }
  for (const item of teachers) {
    const label = splitLabel(item.label);
    const record = { code: label.code || clean(item.code), name: label.label, raw: item };
    teachersByCode.set(record.code, record);
    teacherCodeByName.set(record.name, record.code);
  }
  for (const alias of raw?.extensions?.eighthPeriod?.teacherCodeAliases ?? []) {
    const sourceName = clean(alias.sourceName);
    const mappedCode = clean(alias.mappedCode);
    if (sourceName && mappedCode) teacherCodeByName.set(sourceName, mappedCode);
  }

  // 只在週六補課出現的教師（例如 sat-001）：課表資料有代碼和姓名，但不在教師名單內，補建教師紀錄。
  for (const item of raw?.extensions?.saturday?.teacherSchedules ?? []) {
    const code = clean(item.teacherCode);
    const name = clean(item.teacherName);
    if (!code || !name || teachersByCode.has(code)) continue;
    teachersByCode.set(code, { code, name, raw: { label: `${code}｜${name}`, code, kind: "teacher", saturdayOnly: true } });
    if (!teacherCodeByName.has(name)) teacherCodeByName.set(name, code);
  }
  const courseNames = new Set();
  // 課名來源包含教師端課表：同格並排的另一門課，在班級端只出現在教師欄，教師端才有正式課名。
  for (const item of [...classes, ...teachers]) for (const day of item.schedule?.days ?? []) for (const periodEntry of day.periods ?? []) {
    for (const entry of periodEntry.entries ?? []) if (clean(entry.course)) courseNames.add(clean(entry.course));
  }
  // 班級課表出現、但沒有自己課表頁的教師：以姓名建立教師（若只差一字且對應唯一教師，視為同一人的錯字）。
  const registerTeacher = (name) => {
    if (!name || teacherCodeByName.has(name) || courseNames.has(name) || ROOM_RE.test(name)) return;
    const near = [...teachersByCode.values()].filter((teacher) => editDistanceOne(teacher.name, name));
    if (near.length === 1) { teacherCodeByName.set(name, near[0].code); return; }
    const code = `ext-${name}`;
    teachersByCode.set(code, { code, name, raw: { label: `${code}｜${name}`, code, kind: "teacher", external: true } });
    teacherCodeByName.set(name, code);
  };
  for (const item of classes) for (const day of item.schedule?.days ?? []) for (const periodEntry of day.periods ?? []) {
    const cell = periodEntry.entries ?? [];
    for (const entry of cell) {
      const token = clean(entry.teacher);
      if (!token || teacherCodeByName.has(token)) continue;
      const asCourse = splitCourseToken(token);
      if (ROOM_RE.test(token) || courseNames.has(asCourse.name) || courseNames.has(token)) continue;
      registerTeacher(token);
    }
  }

  const lessons = [];
  const classSlots = new Map();
  const teacherSlots = new Map();
  const dateSpecificClassSlots = new Map();
  const dateSpecificTeacherSlots = new Map();
  const lessonsByClass = new Map();
  const lessonsByTeacher = new Map();
  const sourceConflicts = [];
  const seen = new Set();

  const addLesson = (lesson) => {
    const signature = [lesson.classCode, lesson.teacherCode, lesson.day, lesson.period, lesson.course, lesson.weekType, lesson.date].join("|");
    if (seen.has(signature)) return;
    seen.add(signature);
    lessons.push(lesson);
    const classMap = lesson.date ? dateSpecificClassSlots : classSlots;
    const teacherMap = lesson.date ? dateSpecificTeacherSlots : teacherSlots;
    const classKey = lesson.date ? slotKey(lesson.classCode, lesson.date, lesson.period) : slotKey(lesson.classCode, lesson.day, lesson.period);
    const teacherKey = lesson.date ? slotKey(lesson.teacherCode, lesson.date, lesson.period) : slotKey(lesson.teacherCode, lesson.day, lesson.period);
    pushMap(classMap, classKey, lesson);
    if (lesson.teacherCode) pushMap(teacherMap, teacherKey, lesson);
    pushMap(lessonsByClass, lesson.classCode, lesson);
    if (lesson.teacherCode) pushMap(lessonsByTeacher, lesson.teacherCode, lesson);
  };

  for (const item of classes) {
    const classLabel = splitLabel(item.label);
    const classCode = classLabel.code || clean(item.code);
    const days = item.schedule?.days ?? [];
    for (const day of days) {
      for (const periodEntry of day.periods ?? []) {
        const period = parsePeriodNumber(periodEntry.period);
        if (!period || period > 8) continue;
        const expanded = expandClassCell(periodEntry.entries, { courseNames, teacherCodeByName }).map((item) => ({ ...item, weekType: item.entry.weekType, week: item.entry.week }));
        const cellItems = collapseIdenticalWeekPairs(expanded, (item) => `${item.course}|${item.teacherName}|${item.room}`);
        const hasOddEven = (periodEntry.entries ?? []).some((entry) => normalizeWeekType(entry.weekType));
        const finalItems = hasOddEven ? cellItems : expanded;
        for (const { entry, course, teacherName, mark, room, weekType, week } of finalItems) {
          if (!course && !teacherName) continue;
          const teacherCode = findCodeByName(teacherCodeByName, teacherName);
          const lesson = makeLesson({
            classCode,
            classLabel: classLabel.label,
            teacherCode,
            teacherName: teachersByCode.get(teacherCode)?.name ?? teacherName,
            course,
            mark,
            week: clean(week),
            weekType: clean(weekType),
            day: clean(day.name),
            period,
            date: "",
            source: "class",
          });
          if (room) lesson.room = room;
          addLesson(lesson);
        }
      }
    }
  }

  for (const item of teachers) {
    const teacherLabel = splitLabel(item.label);
    const teacherCode = teacherLabel.code || clean(item.code);
    const days = item.schedule?.days ?? [];
    for (const day of days) {
      for (const periodEntry of day.periods ?? []) {
        const period = parsePeriodNumber(periodEntry.period);
        if (!period || period > 8) continue;
        for (const entry of collapseIdenticalWeekPairs(periodEntry.entries ?? [], (item) => `${clean(item.class)}|${clean(item.course)}`)) {
          const course = clean(entry.course);
          const classCode = findClassCode(classesByCode, classesByLabel, entry.class);
          if (!course && !classCode) continue;
          const existing = (teacherSlots.get(slotKey(teacherCode, clean(day.name), period)) ?? [])
            .find((lesson) => lesson.classCode === classCode && lesson.course === course);
          if (existing) {
            // 班級端與教師端對同一堂課的單雙週說法不同：保留班級端，但記下來讓導入者查（report-special-lessons 會列出）。
            if (normalizeWeekType(existing.weekType) !== normalizeWeekType(entry.weekType)) {
              sourceConflicts.push({ type: "week-mismatch", teacherCode, classCode, course, day: clean(day.name), period, classWeek: clean(existing.weekType), teacherWeek: clean(entry.weekType) });
            }
            continue;
          }
          const classRecord = classesByCode.get(classCode);
          const lesson = makeLesson({
            classCode,
            classLabel: classRecord?.label ?? clean(entry.class),
            teacherCode,
            teacherName: teacherLabel.label,
            course,
            mark: clean(entry.mark),
            week: clean(entry.week),
            weekType: clean(entry.weekType),
            day: clean(day.name),
            period,
            date: "",
            source: "teacher",
          });
          addLesson(lesson);
          sourceConflicts.push({
            type: "teacher-only-slot",
            teacherCode,
            day: clean(day.name),
            period,
            lessonId: lesson.id,
          });
        }
      }
    }
  }

  // ponytail: Saturday is a date-specific overlay; flattening it into a weekly
  // slot would make one Saturday's course appear on every Saturday.
  for (const item of raw?.extensions?.saturday?.classSchedules ?? []) {
    const classCode = clean(item.classCode);
    const classRecord = classesByCode.get(classCode);
    for (const dateEntry of item.dates ?? []) {
      const date = clean(dateEntry.date);
      const day = clean(dateEntry.day) || dateToDay(date);
      for (const periodEntry of dateEntry.periods ?? []) {
        const period = parsePeriodNumber(periodEntry.period);
        if (!date || !period || period > 8) continue;
        for (const entry of periodEntry.entries ?? []) {
          const course = clean(entry.course);
          const teacherName = clean(entry.teacher);
          const teacherCode = clean(entry.teacherCode) || findCodeByName(teacherCodeByName, teacherName);
          if (!course && !teacherName) continue;
          addLesson(makeLesson({
            classCode,
            classLabel: classRecord?.label ?? classCode,
            teacherCode,
            teacherName,
            course,
            mark: clean(entry.mark),
            week: "",
            weekType: "",
            day,
            period,
            date,
            source: "saturday-date-specific",
          }));
        }
      }
    }
  }

  const snapshot = {
    term: raw?.meta?.term ?? "",
    termLabel: raw?.meta?.term_label ?? "",
    school: raw?.meta?.school ?? "",
    source: raw?.meta?.source ?? "",
    fetchedAt: raw?.meta?.fetched_at ?? "",
  };

  // 同班同時段並排不同課（分組上課）：課堂組成與一般課不同，不能調課，只能代課。
  // 資源班、社團等班級的學生來自不同班級，課堂組成不是單一班級：不能調課，只能代課。
  for (const lesson of lessons) {
    if (isIrregularClassCode(lesson.classCode) && lesson.classLabel && lesson.source !== "teacher") {
      lesson.running = true;
      lesson.irregularClass = true;
    }
  }
  const weekVariants = new Map();
  classifyClassSlots(classSlots, teacherSlots, weekVariants);
  classifyClassSlots(dateSpecificClassSlots, dateSpecificTeacherSlots, weekVariants);

  return {
    snapshot,
    eighthOpenDates: new Set((raw?.extensions?.eighthPeriod?.openDates ?? []).map(clean).filter(Boolean)),
    weekCalendar: {
      anchorDate: clean(raw?.extensions?.weekCalendar?.anchorDate),
      anchorWeek: Number(raw?.extensions?.weekCalendar?.anchorWeek) || 1,
    },
    classes: [...classesByCode.values()],
    teachers: [...teachersByCode.values()],
    lessons,
    classSlots,
    teacherSlots,
    dateSpecificClassSlots,
    dateSpecificTeacherSlots,
    lessonsByClass,
    lessonsByTeacher,
    lessonById: new Map(lessons.map((lesson) => [lesson.id, lesson])),
    weekVariants,
    sourceConflicts,
    // 所有出現過的教師姓名（含別名、週六課表、外聘），長的在前；給 maskTeacherNames 用。
    teacherNames: [...new Set([...teacherCodeByName.keys(), ...lessons.map((lesson) => lesson.teacherName)].map(clean))].filter(Boolean).sort((a, b) => b.length - a.length), // ponytail: 單字姓名／別名也遮，代價是課名裡同一個字也會被遮
  };
}

// 要給校外的人看的文字（回報、判讀報告）：把教師姓名換成（姓名）。
export function maskTeacherNames(model, text) {
  return (model?.teacherNames ?? []).reduce((out, name) => out.split(name).join("（姓名）"), String(text ?? ""));
}

export function validateScheduleData(raw) {
  const errors = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["JSON 根物件必須是物件。"] };
  }
  const classes = Array.isArray(raw.classes) ? raw.classes : [];
  const teachers = Array.isArray(raw.teachers) ? raw.teachers : [];
  if (!classes.length) {
    errors.push("缺少 classes 陣列或沒有班級資料。");
  }
  if (!teachers.length) {
    errors.push("缺少 teachers 陣列或沒有教師資料。");
  }
  if (classes.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
    errors.push("classes 陣列含有無效項目。");
  }
  if (teachers.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
    errors.push("teachers 陣列含有無效項目。");
  }
  const saturdaySchedules = raw.extensions?.saturday?.classSchedules;
  if (saturdaySchedules !== undefined && !Array.isArray(saturdaySchedules)) {
    errors.push("週六課表 classSchedules 必須是陣列。");
  }
  if ((Array.isArray(saturdaySchedules) ? saturdaySchedules : []).some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
    errors.push("週六課表含有無效項目。");
  }
  const aliases = raw.extensions?.eighthPeriod?.teacherCodeAliases;
  if (aliases !== undefined && (!Array.isArray(aliases) || aliases.some((item) => !item || typeof item !== "object" || Array.isArray(item)))) {
    errors.push("第八節教師代碼對照表格式無效。");
  }
  const saturdayTeachers = raw.extensions?.saturday?.teacherSchedules;
  if (saturdayTeachers !== undefined && (!Array.isArray(saturdayTeachers) || saturdayTeachers.some((item) => !item || typeof item !== "object" || Array.isArray(item)))) {
    errors.push("週六教師課表 teacherSchedules 格式無效。");
  }
  const openDates = raw.extensions?.eighthPeriod?.openDates;
  if (openDates !== undefined && (!Array.isArray(openDates) || openDates.some((date) => typeof date !== "string"))) {
    errors.push("第八節開課日 openDates 必須是日期字串陣列。");
  }
  let entries = 0;
  for (const [index, schedule] of (Array.isArray(saturdaySchedules) ? saturdaySchedules : []).entries()) {
    if (!Array.isArray(schedule?.dates)) {
      errors.push(`週六課表第 ${index + 1} 筆缺少 dates 陣列。`);
      continue;
    }
    for (const [dateIndex, date] of schedule.dates.entries()) {
      if (!date || typeof date !== "object" || !Array.isArray(date.periods)) {
        errors.push(`週六課表第 ${index + 1} 筆的第 ${dateIndex + 1} 個日期格式無效。`);
        continue;
      }
      for (const [periodIndex, period] of date.periods.entries()) {
        if (!period || typeof period !== "object" || !Array.isArray(period.entries)) {
          errors.push(`週六課表第 ${index + 1} 筆的第 ${dateIndex + 1} 個日期第 ${periodIndex + 1} 節格式無效。`);
          continue;
        }
        entries += period.entries.length;
        if (period.entries.some((entry) => !entry || typeof entry !== "object" || Array.isArray(entry) || typeof entry.course !== "string" || !entry.course.trim())) {
          errors.push(`週六課表第 ${index + 1} 筆的第 ${dateIndex + 1} 個日期第 ${periodIndex + 1} 節含有無效課程。`);
        }
      }
    }
  }
  const checkScheduleShape = (items, label) => {
    for (const [index, item] of (items ?? []).entries()) {
      const days = item?.schedule?.days;
      if (!Array.isArray(days)) {
        errors.push(`${label}第 ${index + 1} 筆缺少 schedule.days 陣列。`);
        continue;
      }
      for (const [dayIndex, day] of days.entries()) {
        if (!day || typeof day !== "object" || !Array.isArray(day.periods)) {
          errors.push(`${label}第 ${index + 1} 筆的第 ${dayIndex + 1} 天課表格式無效。`);
          continue;
        }
        for (const [periodIndex, period] of day.periods.entries()) {
          if (!period || typeof period !== "object" || !Array.isArray(period.entries)) {
            errors.push(`${label}第 ${index + 1} 筆的第 ${dayIndex + 1} 天第 ${periodIndex + 1} 節格式無效。`);
            continue;
          }
          entries += period.entries.length;
          if (period.entries.some((entry) => !entry || typeof entry !== "object" || Array.isArray(entry) || typeof entry.course !== "string" || !entry.course.trim())) {
            errors.push(`${label}第 ${index + 1} 筆的第 ${dayIndex + 1} 天第 ${periodIndex + 1} 節含有無效課程。`);
          }
        }
      }
    }
  };
  checkScheduleShape(classes, "班級");
  checkScheduleShape(teachers, "教師");
  if (entries === 0) {
    errors.push("課表中沒有任何課程資料。");
  }
  return {
    ok: errors.length === 0,
    errors,
    counts: { classes: classes.length, teachers: teachers.length, entries },
  };
}

export function dateToDay(dateValue) {
  const date = new Date(`${dateValue}T12:00:00`);
  if (Number.isNaN(date.valueOf())) return "";
  return ["日", "一", "二", "三", "四", "五", "六"][date.getDay()];
}

function dateOrdinal(dateValue) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(dateValue));
  if (!match) return NaN;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

// 第八節只在校曆框選的日期開課；沒有開課日資料、或日期超出資料範圍時視為不限制。
export function isEighthPeriodOpen(model, date, period) {
  if (Number(period) !== 8) return true;
  // 週六是依日期開課的營隊（extensions.saturday），不套用平日第八節開課日。
  if (dateToDay(date) === "六") return true;
  const open = model?.eighthOpenDates;
  if (!open?.size) return true;
  const sorted = [...open].sort();
  if (date < sorted[0] || date > sorted.at(-1)) return true;
  return open.has(date);
}

export function weekInfoForDate(model, dateValue) {
  const anchorDate = model?.weekCalendar?.anchorDate;
  const anchorWeek = Number(model?.weekCalendar?.anchorWeek);
  if (!anchorDate || !Number.isInteger(anchorWeek) || anchorWeek < 1) return null;
  const anchor = dateOrdinal(anchorDate);
  const current = dateOrdinal(dateValue);
  if (!Number.isFinite(anchor) || !Number.isFinite(current)) return null;
  const weekNumber = anchorWeek + Math.floor((current - anchor) / 604800000);
  if (weekNumber < 1) return null;
  const weekType = weekNumber % 2 ? "odd" : "even";
  return { weekNumber, weekType, label: weekType === "odd" ? "單週" : "雙週" };
}

function normalizeWeekType(value) {
  const weekType = clean(value).toLowerCase();
  if (["odd", "1", "單", "單週"].includes(weekType)) return "odd";
  if (["even", "2", "雙", "雙週"].includes(weekType)) return "even";
  return "";
}

function activeInWeek(lesson, week) {
  const lessonWeek = normalizeWeekType(lesson.weekType);
  return !lessonWeek || lessonWeek === week;
}

function classifyClassSlots(classSlots, teacherSlots, weekVariants) {
  for (const lessons of classSlots.values()) {
    const variants = new Map(lessons.map((lesson) => [lesson, {}]));
    const slotsByWeek = ["odd", "even"].map((week) => {
      const active = lessons.filter((lesson) => activeInWeek(lesson, week));
      const split = new Set(active.map((lesson) => lesson.course).filter(Boolean)).size > 1;
      return active.map((lesson) => {
        const view = { ...lesson };
        const peers = teacherSlots.get(slotKey(lesson.teacherCode, lesson.date || lesson.day, lesson.period));
        if (lesson.classCode && lesson.course && peers?.some((other) =>
          other.classCode && other.classCode !== lesson.classCode && other.course && activeInWeek(other, week))) {
          view.combinedClass = true;
          view.running = true;
        } else if (split && lesson.course && !lesson.running) {
          view.splitClass = true;
          view.splitGroup = `${lesson.classCode}|${lesson.course}`;
        }
        variants.get(lesson)[week] = view;
        return view;
      });
    });
    annotateCoTeachingSlots(slotsByWeek);
    for (const [lesson, views] of variants) {
      const { odd, even } = views;
      // 未指定週別時維持較嚴格的分類；已指定週別的查詢共用原課堂 ID。
      const active = Object.values(views);
      Object.assign(lesson, active.find((v) => v.combinedClass) ?? active.find((v) => v.splitClass) ?? active[0]);
      if (odd && even && (odd.combinedClass !== even.combinedClass || odd.splitClass !== even.splitClass ||
        odd.coTeachingTeacherCodes?.join("|") !== even.coTeachingTeacherCodes?.join("|"))) {
        odd.weekType = "odd";
        even.weekType = "even";
        weekVariants.set(lesson, views);
      }
    }
  }
}

// 課堂組成必須相同才能互調：一般課只能換一般課，分組課只能換同分組的課。
export function sameStudentComposition(a, b) {
  if (!a?.splitGroup && !b?.splitGroup) return true;
  return Boolean(a?.splitGroup) && a.splitGroup === b?.splitGroup;
}

// 課表右下角的小標記：跑班（各班打散）或分組（同班分組）。
export function lessonKindLabel(lesson) {
  if (lesson?.splitClass) return "分組";
  if (lesson?.running) return "跑班";
  return "";
}

function annotateCoTeachingSlots(slotMap) {
  for (const lessons of slotMap.values()) {
    const grouped = new Map();
    for (const lesson of lessons) {
      if (lesson.running || !lesson.teacherCode || !lesson.course) continue;
      const key = `${lesson.course}|${normalizeWeekType(lesson.weekType)}`;
      const group = grouped.get(key) ?? [];
      group.push(lesson);
      grouped.set(key, group);
    }
    for (const group of grouped.values()) {
      const teachers = [...new Map(group.map((lesson) => [lesson.teacherCode, lesson])).values()];
      if (teachers.length < 2) continue;
      const teacherCodes = teachers.map((lesson) => lesson.teacherCode);
      const teacherNames = teachers.map((lesson) => lesson.teacherName || lesson.teacherCode);
      const first = teachers[0];
      const groupId = `co:${first.classCode}|${first.date || first.day}|${first.period}|${first.course}|${normalizeWeekType(first.weekType)}`;
      for (const lesson of group) {
        lesson.coTeaching = true;
        lesson.coTeachingGroupId = groupId;
        lesson.coTeachingTeacherCodes = teacherCodes;
        lesson.coTeachingTeacherNames = teacherNames;
      }
    }
  }
}

function teachingGroupCodes(lesson) {
  return [...new Set([
    ...(Array.isArray(lesson?.coTeachingTeacherCodes) ? lesson.coTeachingTeacherCodes : []),
    lesson?.teacherCode,
  ].filter(Boolean))];
}

function exchangeGroupInfo(target, reciprocal) {
  const targetTeacherCodes = teachingGroupCodes(target);
  const reciprocalTeacherCodes = teachingGroupCodes(reciprocal);
  return {
    targetTeacherCodes,
    reciprocalTeacherCodes,
    requiresAllTeachers: targetTeacherCodes.length > 1 || reciprocalTeacherCodes.length > 1,
  };
}

function canExchangeTeachingGroups(model, target, reciprocal, reserved, exemptReciprocalAtTarget = new Set()) {
  const info = exchangeGroupInfo(target, reciprocal);
  const targetWeekType = normalizeWeekType(target.weekType) || weekInfoForDate(model, target.date)?.weekType || "";
  const reciprocalWeekType = normalizeWeekType(reciprocal.weekType) || weekInfoForDate(model, reciprocal.date)?.weekType || targetWeekType;
  const targetDate = target.date ?? "";
  const reciprocalDate = reciprocal.date ?? "";
  return info.targetTeacherCodes.every((teacherCode) =>
    isTeacherFree(model, teacherCode, reciprocal.day, reciprocal.period, reserved, reciprocalDate, reciprocalWeekType)
  ) && info.reciprocalTeacherCodes.every((teacherCode) =>
    exemptReciprocalAtTarget.has(teacherCode) || isTeacherFree(model, teacherCode, target.day, target.period, reserved, targetDate, targetWeekType)
  );
}

function filterLessonsForWeek(model, lessons, date = "", weekType = "") {
  const requested = normalizeWeekType(weekType) || weekInfoForDate(model, date)?.weekType || "";
  if (!requested) return lessons;
  return lessons.filter((lesson) => activeInWeek(lesson, requested))
    .map((lesson) => model.weekVariants?.get(lesson)?.[requested] ?? lesson);
}

export function dateRange(start, end, limit = 400) {
  const first = new Date(`${start}T12:00:00`);
  const last = new Date(`${end}T12:00:00`);
  if (Number.isNaN(first.valueOf()) || Number.isNaN(last.valueOf()) || first > last) return [];
  const dates = [];
  for (let cursor = first; cursor <= last && dates.length < limit; cursor.setDate(cursor.getDate() + 1)) {
    dates.push(cursor.toISOString().slice(0, 10));
  }
  return dates;
}

export function lessonsAt(model, teacherCode, day, period, date = "", weekType = "") {
  if (date) {
    const dateLessons = model.dateSpecificTeacherSlots?.get(slotKey(teacherCode, date, period));
    if (dateLessons?.length) return dateLessons;
  }
  return filterLessonsForWeek(model, model.teacherSlots.get(slotKey(teacherCode, day, period)) ?? [], date, weekType);
}

export function isTeacherFree(model, teacherCode, day, period, reserved = new Set(), date = "", weekType = "") {
  return lessonsAt(model, teacherCode, day, period, date, weekType).length === 0 &&
    !reservedSlotKey(model, reserved, { teacherCode, day, period, date, weekType });
}

// 保留既有的教師鍵；班級鍵另加 class 前綴，避免班級與教師代碼相同。
export function reservedSlotKey(model, reserved, { teacherCode, classCode, day, period, date, weekType }, fallbackWeek = "") {
  if (!reserved.size) return;
  function match(...parts) {
    const weekly = slotKey(...parts, day, period);
    if (reserved.has(weekly)) return weekly;
    const dated = date && slotKey(...parts, date, period);
    if (dated && reserved.has(dated)) return dated;
  }
  const week = normalizeWeekType(weekType) || weekInfoForDate(model, date)?.weekType || fallbackWeek;
  // 每週各自沿「同教師合班、同班分組」找出受影響的師生，避免把不同週的關係串起來。
  for (const activeWeek of week ? [week] : ["odd", "even"]) {
    const teachers = new Set([teacherCode]);
    const classes = new Set();
    for (const code of teachers) {
      const teacherLock = match(code);
      if (teacherLock) return teacherLock;
      const busy = lessonsAt(model, code, day, period, date, activeWeek);
      for (const group of [classCode, ...busy.map((lesson) => lesson.classCode)]) {
        if (!group || classes.has(group)) continue;
        classes.add(group);
        const classLock = match("class", group);
        if (classLock) return classLock;
        const peers = (date && model.dateSpecificClassSlots?.get(slotKey(group, date, period))) ||
          model.classSlots?.get(slotKey(group, day, period)) ||
          (model.lessonsByClass?.get(group) ?? []).filter((lesson) =>
            lesson.day === day && lesson.period === period && (!lesson.date || lesson.date === date));
        for (const peer of peers) {
          if (peer.teacherCode && activeInWeek(peer, activeWeek)) teachers.add(peer.teacherCode);
        }
      }
    }
  }
}

function hasTeacher(model, teacherCode) {
  return model.teachers.some((teacher) => teacher.code === teacherCode);
}

function reciprocalLessons(model, target, candidateTeacherCode, currentTeacherCode, reserved, exchangeDays, sameClassOnly, allowSameClass = false, requireAllTeachers = false, allowCandidateBusyAtTarget = false) {
  // ponytail: the selected processing range and the allowed return weekdays are separate concerns.
  const lessons = model.lessonsByTeacher.get(candidateTeacherCode) ?? [];
  const targetWeekType = normalizeWeekType(target.weekType) || weekInfoForDate(model, target.date)?.weekType || "";
  return filterLessonsForWeek(model, lessons, target.date, targetWeekType).filter((lesson) =>
    (sameClassOnly ? lesson.classCode === target.classCode : allowSameClass || lesson.classCode !== target.classCode) &&
    exchangeDays.has(lesson.day) &&
    !lesson.running &&
    sameStudentComposition(target, lesson) &&
    !reservedSlotKey(model, reserved, lesson, targetWeekType) &&
    isTeacherFree(model, currentTeacherCode, lesson.day, lesson.period, reserved, lesson.date, targetWeekType) &&
    (!requireAllTeachers || canExchangeTeachingGroups(model, target, lesson, reserved, allowCandidateBusyAtTarget ? new Set([candidateTeacherCode]) : new Set())) &&
    !(lesson.day === target.day && lesson.period === target.period && lesson.date === target.date)
  );
}

// 特殊課各自成類：輔導課（tutoringPeriods，例如第八節）和週六課，鐘點費和一般課不同。
// 預設只能和同類的課直接互換；allowMixedSwap 為 true（使用者在畫面上一鍵開放）才能跨類。同班的跨類互換仍可走「互代」。
export function canDirectExchange(target, lesson) {
  if (SCHOOL_CONFIG.allowMixedSwap) return true;
  const periods = SCHOOL_CONFIG.tutoringPeriods ?? [];
  const kind = (item) => (item.day === "六" ? "六" : periods.includes(Number(item.period)) ? "輔" : "");
  return kind(target) === kind(lesson);
}

function allLessonsForTeacher(model, teacherCode, exchangeDays, weekType = "") {
  return filterLessonsForWeek(model, model.lessonsByTeacher.get(teacherCode) ?? [], "", weekType)
    .filter((lesson) => exchangeDays.has(lesson.day));
}

function teacherName(model, teacherCode) {
  return model.teachers.find((teacher) => teacher.code === teacherCode)?.name ?? teacherCode;
}

export function lessonKey(lesson) {
  return lesson?.id ?? [lesson?.teacherCode, lesson?.classCode, lesson?.day, lesson?.period, lesson?.date].join("|");
}

function cachedByGroup(build) {
  const cache = new Map();
  return (lesson) => {
    const group = teachingGroupCodes(lesson);
    const key = group.length > 1 ? [...group].sort().join("|") : "";
    if (!cache.has(key)) cache.set(key, build(key ? group : []));
    return cache.get(key);
  };
}

function releaseTree(model, blockedTeacherCode, day, period, initiatorCode, visited, depth, reserved, maxDepth, exchangeDays, date = "", weekType = "", usedLessonIds = new Set()) {
  if (reservedSlotKey(model, reserved, { teacherCode: blockedTeacherCode, day, period, date, weekType })) return null;
  const busy = lessonsAt(model, blockedTeacherCode, day, period, date, weekType);
  if (!busy.length) {
    return { free: true, children: [] };
  }
  if (depth >= maxDepth) return null;
  const blockedLesson = busy[0];
  if (blockedLesson.running || usedLessonIds.has(lessonKey(blockedLesson))) return null;
  // A co-teaching lesson cannot be released by moving only one of its teachers.
  // The direct root exchange handles a complete co-teaching group; nested release
  // steps stay conservative until every member can move together.
  if (teachingGroupCodes(blockedLesson).length > 1) return null;

  const children = [];
  for (const helper of model.teachers) {
    if (visited.includes(helper.code) || helper.code === initiatorCode) continue;

    const helperLessons = allLessonsForTeacher(model, helper.code, exchangeDays, weekType)
      .filter((lesson) =>
        !lesson.running &&
        sameStudentComposition(blockedLesson, lesson) &&
        lesson.classCode === blockedLesson.classCode &&
        !usedLessonIds.has(lessonKey(lesson)) &&
        !reservedSlotKey(model, reserved, lesson, weekType) &&
        !(lesson.day === day && lesson.period === period && lesson.date === date) &&
        isTeacherFree(model, blockedTeacherCode, lesson.day, lesson.period, reserved, lesson.date, weekType) &&
        canDirectExchange(blockedLesson, lesson) &&
        canExchangeTeachingGroups(model, blockedLesson, lesson, reserved, new Set([helper.code])) &&
        !teachingGroupCodes(lesson).some((code) => visited.includes(code))
      );
    if (!helperLessons.length) continue;

    // 協同授課整組都要接手原節次，往下找的人不可再用到他們；同一組協同只算一次。
    const helperTreeOf = cachedByGroup((group) => releaseTree(
      model,
      helper.code,
      day,
      period,
      initiatorCode,
      [...new Set([...visited, helper.code, ...group])],
      depth + 1,
      reserved,
      maxDepth,
      exchangeDays,
      date,
      weekType,
      usedLessonIds,
    ));

    for (const helperLesson of helperLessons) {
      const helperTree = helperTreeOf(helperLesson);
      if (!helperTree) continue;
      const leg = {
        type: "調課",
        fromTeacherCode: blockedTeacherCode,
        fromTeacherName: teacherName(model, blockedTeacherCode),
        fromLesson: blockedLesson,
        toTeacherCode: helper.code,
        toTeacherName: helper.name,
        toLesson: helperLesson,
        // Keep the legacy fields so existing candidate rendering remains valid.
        teacherCode: helper.code,
        teacherName: helper.name,
        covers: blockedLesson,
        day,
        period,
        date,
        fromDate: blockedLesson.date ?? "",
        toDate: helperLesson.date ?? "",
        adjustmentDate: "",
        coTeaching: exchangeGroupInfo(blockedLesson, helperLesson),
      };
      children.push({
        key: `${helper.code}|${lessonKey(helperLesson)}`,
        teacherCode: helper.code,
        teacherName: helper.name,
        lesson: helperLesson,
        blockedLesson,
        leg,
        next: helperTree,
      });
    }
  }

  return { free: false, blockedLesson, children };
}

function countReleasePaths(tree, remaining, memo = new WeakMap()) {
  if (!tree) return 0;
  const cached = memo.get(tree)?.get(remaining);
  if (cached != null) return cached;
  const value = remaining === 0
    ? (tree.free ? 1 : 0)
    : tree.children.reduce((total, child) => total + countReleasePaths(child.next, remaining - 1, memo), 0);
  const values = memo.get(tree) ?? new Map();
  values.set(remaining, value);
  memo.set(tree, values);
  return value;
}

function countDirectChildren(tree, remaining, memo = new WeakMap()) {
  if (!tree || remaining <= 0) return 0;
  return tree.children.filter((child) => countReleasePaths(child.next, remaining - 1, memo) > 0).length;
}

function releasePaths(tree, remaining) {
  if (!tree) return [];
  if (remaining === 0) return tree.free ? [{ helpers: [], legs: [] }] : [];
  const paths = [];
  for (const child of tree.children) {
    for (const tail of releasePaths(child.next, remaining - 1)) {
      paths.push({
        helpers: [child.teacherCode, ...tail.helpers],
        // Nested releases must happen before the outer release.
        legs: [...tail.legs, child.leg],
      });
    }
  }
  return paths;
}

function annotateReleaseTree(tree, remaining, memo = new WeakMap()) {
  if (!tree) return null;
  const children = remaining > 0
    ? tree.children.filter((child) => countReleasePaths(child.next, remaining - 1, memo) > 0)
    : [];
  return {
    free: tree.free,
    blockedLesson: tree.blockedLesson,
    directChildCount: countDirectChildren(tree, remaining, memo),
    totalDescendantCount: countReleasePaths(tree, remaining, memo),
    children: children.map((child) => ({
      key: child.key,
      teacherCode: child.teacherCode,
      teacherName: child.teacherName,
      lesson: child.lesson,
      blockedLesson: child.blockedLesson,
      leg: child.leg,
      directChildCount: countDirectChildren(child.next, remaining - 1, memo),
      totalDescendantCount: countReleasePaths(child.next, Math.max(remaining - 1, 0), memo),
      children: annotateReleaseTree(child.next, Math.max(remaining - 1, 0), memo),
    })),
  };
}

/**
 * Turn a root adjustment plus a selected tree path into one complete plan.
 * The UI deliberately calls this only after the user chooses every layer.
 */
export function materializeMultiPlan(firstAdjustment, pathKeys = []) {
  const requiredHelpers = Math.max(0, Number(firstAdjustment?.angle ?? 0) - 2);
  if (!firstAdjustment?.tree || !firstAdjustment.finalLeg || pathKeys.length !== requiredHelpers) return null;

  let node = firstAdjustment.tree;
  const selectedNodes = [];
  for (const pathKey of pathKeys) {
    const child = node?.children?.find((item) => item.key === pathKey);
    if (!child) return null;
    selectedNodes.push(child);
    node = child.children;
  }
  if (!node?.free) return null;

  const releaseLegs = selectedNodes.map((item) => item.leg).filter(Boolean);
  if (releaseLegs.length !== requiredHelpers) return null;
  const displayChain = [...releaseLegs, firstAdjustment.finalLeg];
  const legs = [...releaseLegs].reverse().concat(firstAdjustment.finalLeg);
  const teacherCodes = [
    firstAdjustment.finalLeg.fromTeacherCode,
    ...selectedNodes.map((item) => item.teacherCode),
    firstAdjustment.finalLeg.toTeacherCode,
  ].filter((code, index, values) => code && values.indexOf(code) === index);
  return {
    type: "多角調",
    angle: firstAdjustment.angle,
    teacher: firstAdjustment.teacher,
    target: firstAdjustment.target,
    reciprocal: firstAdjustment.reciprocal,
    coTeaching: firstAdjustment.coTeaching,
    chain: displayChain,
    displayChain,
    adjustmentChain: displayChain,
    inquiryChain: [...displayChain].reverse(),
    legs,
    teacherCodes,
    label: `${firstAdjustment.angle}角調：${firstAdjustment.teacherName}，已完成 ${firstAdjustment.angle - 1} 條調課腿`,
  };
}

// 多角調的調課鏈依「詢問／確認」的順序排成各層：第 1 層＝我與第一位老師互調，
// 第 k 層＝第 k-1 位老師把原節次的課和第 k 位老師互調（釋放空堂）。順著老師接下去找，不依賴陣列原本的順序。
export function multiChainLayers(candidate) {
  const source = candidate?.displayChain?.length ? candidate.displayChain : candidate?.legs?.length ? candidate.legs : candidate?.chain ?? [];
  const legs = source.filter((leg) => leg?.fromTeacherCode && leg?.toTeacherCode);
  const layers = [];
  let leg = legs.find((item) => item.fromLesson?.id && item.fromLesson.id === candidate?.target?.id) ?? legs.at(-1);
  while (leg && !layers.includes(leg)) {
    layers.push(leg);
    const teacherCode = leg.toTeacherCode;
    leg = legs.find((item) => !layers.includes(item) && item.fromTeacherCode === teacherCode);
  }
  return layers;
}

// 課務組要的是「每一堂課之後由誰上」：每一層換動兩堂課——原節次那堂由對方接手（out），對方那堂由這一方接手（back）。
export function multiChainMoves(candidate, targetDate = "") {
  const legs = Array.isArray(candidate?.legs) ? candidate.legs : [];
  return multiChainLayers(candidate).map((leg, index) => {
    const legIndex = legs.findIndex((item) => item.fromTeacherCode === leg.fromTeacherCode && item.toTeacherCode === leg.toTeacherCode && item.toLesson?.id === leg.toLesson?.id);
    const saved = candidate.plannedSegmentDates?.find((segment) => segment?.index === legIndex)?.dates?.[0];
    return {
      layer: index + 1,
      leg,
      out: { lesson: leg.fromLesson, date: targetDate, takenBy: leg.toTeacherName ?? "" },
      back: { lesson: leg.toLesson, date: leg.toDate || leg.toLesson?.date || saved || "", takenBy: leg.fromTeacherName ?? "" },
    };
  });
}

// 一堂調課的識別：同時代表「這一層的老師（toTeacher）拿這堂課來換」。
export function legSignature(leg) {
  return `${leg.fromTeacherCode}>${leg.toTeacherCode}:${leg.toLesson?.id ?? ""}`;
}

// 黃色多角調的詢問進度。詢問順序由使用者決定，所以記的是「哪幾位同意了」（proposal.agreedLegs），不是問到第幾位。
// focus＝目前點選的那一位。資料可能來自上傳的安排檔（不可信）：只認得鏈上真的有的識別。
export function multiChainProgress(proposal, focus = "") {
  const candidates = Array.isArray(proposal?.candidates) ? proposal.candidates : [];
  const routes = candidates.map((candidate) => multiChainLayers(candidate).map(legSignature));
  const total = routes[0]?.length ?? 0;
  const clamp = (value, max) => {
    const number = Math.floor(Number(value));
    return Number.isFinite(number) ? Math.min(Math.max(number, 0), max) : 0;
  };
  const route = (index) => routes[clamp(index, Math.max(routes.length - 1, 0))] ?? [];
  const known = new Set(routes.flat());
  const saved = proposal?.status === "confirmed" ? route(proposal.finalCandidateIndex)
    : Array.isArray(proposal?.agreedLegs) ? proposal.agreedLegs
    : route(proposal?.chainPick).slice(0, clamp(proposal?.confirmedLayers, total)); // 舊存檔：依序問到第幾位
  const agreed = new Set(saved.filter((key) => known.has(key)));
  const complete = routes.flatMap((keys, index) => keys.length && keys.every((key) => agreed.has(key)) ? [index] : []);
  const allAgreed = complete.length > 0;
  const pending = [...known].filter((key) => !agreed.has(key));
  // 只剩一位還沒問時不必再點一次。
  const focusKey = known.has(focus) ? focus : !allAgreed && pending.length === 1 ? pending[0] : "";
  const focusRoute = routes.findIndex((keys) => keys.includes(focusKey));
  const asking = proposal?.status === "confirming" && Boolean(focusKey) && !agreed.has(focusKey);
  const current = asking ? routes[focusRoute].indexOf(focusKey) + 1 : 0; // 0＝沒有正在問誰
  const lastLayer = asking && current === total;
  return {
    total,
    agreed,
    confirmed: Math.max(0, ...routes.map((keys) => keys.filter((key) => agreed.has(key)).length)),
    complete,
    allAgreed,
    focusKey,
    current,
    lastLayer,
    // 問第 k 位要同時答應第 k 層與第 k+1 層；倒數第二位要從最後一層選項中勾出他願意換的。
    penultimate: asking && current === total - 1,
    failedLayer: clamp(proposal?.failedLayer, total),
    // 最後一層還有其他選項時，失敗只拿掉那一個選項；其他情況整條鏈退回紅色。
    failureDropsOption: lastLayer && candidates.length > 1,
    // 正在問的那條路線；都問完後是要採用的方案。-1＝有好幾個方案都全員同意，要使用者點一個。
    pickIndex: asking ? focusRoute : complete.length === 1 ? complete[0] : complete.find((index) => routes[index].at(-1) === focusKey) ?? -1,
  };
}

/**
 * Enumerate pure one-to-one adjustment chains. The returned angle includes the
 * current teacher, so a 5-angle plan contains four teachers to be found.
 */
export function enumerateMultiPlans(model, options) {
  const {
    currentTeacherCode,
    target,
    teacherFilter = new Set(model.teachers.map((teacher) => teacher.code)),
    reserved = new Set(),
    exchangeDays = new Set(VISIBLE_DAYS),
    maxTeachers = 5,
    maxDepth = Math.max(1, maxTeachers - 2),
    angles = [3, 4, 5],
    materializePlans = true,
  } = options;
  const requestedAngles = new Set(angles.map(Number).filter((angle) => [3, 4, 5].includes(angle)));
  const byAngle = Object.fromEntries([3, 4, 5].map((angle) => [angle, {
    firstAdjustments: [],
    plans: [],
    totalCount: 0,
  }]));
  if (!target || target.running || !hasTeacher(model, currentTeacherCode) || maxTeachers < 3 || reservedSlotKey(model, reserved, target)) return { byAngle };

  const targetWeekType = normalizeWeekType(target.weekType) || weekInfoForDate(model, target.date)?.weekType || "";
  const maxHelpers = Math.min(
    maxTeachers - 2,
    maxDepth,
    3,
    Math.max(...[...requestedAngles].map((angle) => angle - 2), 0),
  );
  const firstByKey = new Map();
  const planKeys = new Set();

  for (const candidateTeacher of model.teachers) {
    if (candidateTeacher.code === currentTeacherCode || !teacherFilter.has(candidateTeacher.code)) continue;
    if (isTeacherFree(model, candidateTeacher.code, target.day, target.period, reserved, target.date ?? "", targetWeekType)) continue;

    const classReciprocal = reciprocalLessons(model, target, candidateTeacher.code, currentTeacherCode, reserved, exchangeDays, true, false, true, true)
      .filter((lesson) => canDirectExchange(target, lesson));
    if (!classReciprocal.length) continue;

    const releaseOf = cachedByGroup((group) => {
      const tree = releaseTree(
        model,
        candidateTeacher.code,
        target.day,
        target.period,
        currentTeacherCode,
        [...new Set([currentTeacherCode, candidateTeacher.code, ...group])],
        0,
        reserved,
        maxHelpers,
        exchangeDays,
        target.date ?? "",
        targetWeekType,
        new Set([lessonKey(target)]),
      );
      if (!tree) return null;

      const releaseMemo = new WeakMap();
      const releaseByHelperCount = new Map();
      for (let helperCount = 1; helperCount <= maxHelpers; helperCount += 1) {
        const angle = helperCount + 2;
        if (!requestedAngles.has(angle)) continue;
        const totalCount = countReleasePaths(tree, helperCount, releaseMemo);
        if (totalCount) {
          releaseByHelperCount.set(helperCount, {
            totalCount,
            paths: materializePlans ? releasePaths(tree, helperCount) : [],
          });
        }
      }
      return releaseByHelperCount.size ? { tree, releaseMemo, releaseByHelperCount } : null;
    });

    for (const reciprocal of classReciprocal) {
      const release = releaseOf(reciprocal);
      if (!release) continue;
      const { tree, releaseMemo, releaseByHelperCount } = release;
      const firstKey = `${candidateTeacher.code}|${lessonKey(reciprocal)}`;
      const finalLeg = {
        type: "調課",
        fromTeacherCode: currentTeacherCode,
        fromTeacherName: teacherName(model, currentTeacherCode),
        fromLesson: target,
        toTeacherCode: candidateTeacher.code,
        toTeacherName: candidateTeacher.name,
        toLesson: reciprocal,
        teacherCode: candidateTeacher.code,
        teacherName: candidateTeacher.name,
        covers: target,
        day: target.day,
        period: target.period,
        date: target.date ?? "",
        fromDate: target.date ?? "",
        toDate: reciprocal.date ?? "",
        adjustmentDate: "",
        coTeaching: exchangeGroupInfo(target, reciprocal),
      };
      const first = firstByKey.get(firstKey) ?? {
        key: firstKey,
        teacher: candidateTeacher,
        teacherCode: candidateTeacher.code,
        teacherName: candidateTeacher.name,
        target,
        reciprocal,
        finalLeg,
        byAngle: {},
        tree: annotateReleaseTree(tree, maxHelpers, releaseMemo),
      };
      first.finalLeg = finalLeg;
      first.target = target;
      first.reciprocal = reciprocal;
      for (const [helperCount, search] of releaseByHelperCount) {
        const angle = helperCount + 2;
        const stats = {
          directChildCount: countDirectChildren(tree, helperCount),
          totalDescendantCount: search.totalCount,
          tree: annotateReleaseTree(tree, helperCount, releaseMemo),
        };
        first.byAngle[angle] = stats;
        first.byAngle[angle].valid = search.totalCount > 0;
        byAngle[angle].totalCount += search.totalCount;
        if (!materializePlans) continue;
        const list = byAngle[angle]?.plans;
        if (!list) continue;
        for (const path of search.paths) {
          const legs = [...path.legs, finalLeg];
          const teacherCodes = [currentTeacherCode, ...path.helpers, candidateTeacher.code]
            .filter((code, index, values) => values.indexOf(code) === index);
          if (teacherCodes.length !== angle) continue;
          const signature = legs.map((leg) => `${leg.fromTeacherCode}:${lessonKey(leg.fromLesson)}>${leg.toTeacherCode}:${lessonKey(leg.toLesson)}`).join(";");
          if (planKeys.has(signature)) continue;
          planKeys.add(signature);
          list.push({
            type: "多角調",
            angle,
            teacher: candidateTeacher,
            target,
            reciprocal,
            firstAdjustment: {
              angle,
              teacher: candidateTeacher,
              teacherCode: candidateTeacher.code,
              teacherName: candidateTeacher.name,
              reciprocal,
              tree: stats.tree,
              finalLeg,
              target,
              directChildCount: stats.directChildCount,
              descendantCount: stats.totalDescendantCount,
              totalDescendantCount: stats.totalDescendantCount,
              coTeaching: exchangeGroupInfo(target, reciprocal),
            },
            chain: legs,
            legs,
            teacherCodes,
            directChildCount: stats.directChildCount,
            descendantCount: stats.totalDescendantCount,
            totalDescendantCount: stats.totalDescendantCount,
            firstAdjustmentStats: stats,
            coTeaching: exchangeGroupInfo(target, reciprocal),
            label: `${angle}角調：${candidateTeacher.name}，共 ${angle - 1} 條調課腿`,
          });
        }
      }
      firstByKey.set(firstKey, first);
    }
  }

  for (const first of firstByKey.values()) {
    for (const [angleText, stats] of Object.entries(first.byAngle)) {
      const angle = Number(angleText);
      if (!stats.valid) continue;
      byAngle[angle].firstAdjustments.push({
        ...first,
        angle,
        tree: stats.tree,
        directChildCount: stats.directChildCount,
        descendantCount: stats.totalDescendantCount,
        totalDescendantCount: stats.totalDescendantCount,
      });
    }
  }
  return { byAngle };
}

// Public integration seam: keep the UI-facing shape plain and keyed by angle.
export function enumerateMultiChains(model, options) {
  return enumerateMultiPlans(model, options).byAngle;
}

export function findCandidates(model, options) {
  const {
    currentTeacherCode,
    target,
    start,
    end,
    teacherFilter = new Set(model.teachers.map((teacher) => teacher.code)),
    reserved = new Set(),
    advanced = true,
    multiAngle = null,
    precomputedMultiPlans = null,
    maxTeachers = 5,
    maxDepth = 3,
    exchangeDays = new Set(VISIBLE_DAYS),
  } = options;
  if (!target || !hasTeacher(model, currentTeacherCode) || reservedSlotKey(model, reserved, target)) return [];
  const candidates = [];
  const seen = new Set();
  const currentTeacher = model.teachers.find((teacher) => teacher.code === currentTeacherCode);
  const targetIsRunning = target.running;
  const targetDate = target.date ?? "";
  const targetWeekType = normalizeWeekType(target.weekType) || weekInfoForDate(model, targetDate)?.weekType || "";
  const multiPlans = advanced && !targetIsRunning
    ? precomputedMultiPlans ?? enumerateMultiPlans(model, {
      currentTeacherCode,
      target,
      teacherFilter,
      reserved,
      exchangeDays,
      maxTeachers,
      maxDepth,
      angles: multiAngle ? [Number(multiAngle)] : [3, 4, 5],
      materializePlans: false,
    })
    : { byAngle: {} };

  for (const candidateTeacher of model.teachers) {
    if (candidateTeacher.code === currentTeacherCode || !teacherFilter.has(candidateTeacher.code)) continue;
    const freeAtTarget = isTeacherFree(model, candidateTeacher.code, target.day, target.period, reserved, targetDate, targetWeekType);
    if (freeAtTarget && !targetIsRunning) {
      const classReciprocal = reciprocalLessons(model, target, candidateTeacher.code, currentTeacherCode, reserved, exchangeDays, true, false, true)
        .filter((lesson) => canDirectExchange(target, lesson));
      const teacherReciprocal = reciprocalLessons(model, target, candidateTeacher.code, currentTeacherCode, reserved, exchangeDays, false);
      const sameClassBoundaryReciprocal = reciprocalLessons(model, target, candidateTeacher.code, currentTeacherCode, reserved, exchangeDays, false, true)
        .filter((lesson) => lesson.classCode === target.classCode && !canDirectExchange(target, lesson));
      const mutualReciprocal = [...teacherReciprocal, ...sameClassBoundaryReciprocal];
      for (const lesson of classReciprocal) {
        // 協同授課的課是同一節：整組教師只出一個方案，不要每位協同教師各列一張。
        const key = lesson.coTeachingGroupId ? `exchange|${lesson.coTeachingGroupId}` : `exchange|${candidateTeacher.code}|${lesson.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        candidates.push({
          type: "調課",
          teacher: candidateTeacher,
          target,
          reciprocal: lesson,
          chain: [],
          coTeaching: exchangeGroupInfo(target, lesson),
          label: `${candidateTeacher.name} 可與同班級課程一換一${exchangeGroupInfo(target, lesson).requiresAllTeachers ? "（協同授課教師需同時空堂）" : ""}`,
        });
      }
      for (const lesson of mutualReciprocal) {
        const key = `mutual|${candidateTeacher.code}|${lesson.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        candidates.push({
          type: "互代",
          teacher: candidateTeacher,
          target,
          reciprocal: lesson,
          chain: [],
          label: `${candidateTeacher.name} 可互相代一堂課，不限同班級`,
        });
      }
    }

    if (freeAtTarget) {
      const key = `substitute|${candidateTeacher.code}`;
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push({
          type: "代課",
          teacher: candidateTeacher,
          target,
          reciprocal: null,
          chain: [],
          coTeaching: {
            targetTeacherCodes: teachingGroupCodes(target),
            reciprocalTeacherCodes: [],
            requiresAllTeachers: false,
            substituteSingle: teachingGroupCodes(target).length > 1,
          },
          label: `${candidateTeacher.name} 在該節為空堂${teachingGroupCodes(target).length > 1 ? "（另一位協同教師仍授課）" : ""}`,
        });
      }
    }

  }

  if (advanced && !targetIsRunning) {
    const planBuckets = multiAngle
      ? [multiPlans.byAngle?.[multiAngle]].filter(Boolean)
      : Object.values(multiPlans.byAngle ?? {});
    for (const plans of planBuckets) {
      const candidatesForBucket = plans.plans?.length
        ? plans.plans
        : (plans.firstAdjustments ?? []).map((first) => ({
          type: "多角調",
          angle: first.angle,
          teacher: first.teacher,
          target,
          reciprocal: first.reciprocal,
          firstAdjustment: first,
          chain: [],
          legs: [],
          teacherCodes: [currentTeacherCode, first.teacherCode],
          coTeaching: first.coTeaching,
          directChildCount: first.directChildCount,
          descendantCount: first.descendantCount,
          totalDescendantCount: first.totalDescendantCount,
          multiPath: [],
          multiComplete: false,
          label: `${first.angle}角調：先與${first.teacherName}調課，再逐層處理後續課務`,
        }));
      for (const plan of candidatesForBucket) {
        const key = `multi|${plan.angle}|${plan.teacher.code}|${lessonKey(plan.reciprocal)}|${plan.legs?.map((leg) => `${leg.fromTeacherCode}:${lessonKey(leg.fromLesson)}>${leg.toTeacherCode}:${lessonKey(leg.toLesson)}`).join(";") ?? "root"}`;
        if (seen.has(key)) continue;
        seen.add(key);
        candidates.push(plan);
      }
    }
  }

  const filters = SCHOOL_CONFIG.candidateFilters ?? [];
  const allowed = filters.length ? candidates.filter((candidate) => filters.every((filter) => filter(candidate, { model, target, currentTeacherCode }) !== false)) : candidates;
  return allowed.sort((a, b) => {
    const rank = { 調課: 0, 互代: 1, 代課: 2, 多角調: 3 };
    return (rank[a.type] - rank[b.type]) || a.teacher.name.localeCompare(b.teacher.name, "zh-Hant");
  });
}

// 社團、資源班等：學生來自不同班級，不是固定一班學生的班級。班號規則在 school-config.js 的 irregularClassPattern。
const IRREGULAR_CLASS_RE = new RegExp(SCHOOL_CONFIG.irregularClassPattern);
export function isIrregularClassCode(code) {
  return IRREGULAR_CLASS_RE.test(clean(code));
}

export function lessonDisplay(lesson) {
  if (!lesson) return [];
  // 「(兼2)」之類是來源課表的兼課標記，不是課名，顯示時拿掉。
  const course = String(lesson.course ?? "").replace(/[（(]兼\d*[）)]/g, "").trim() || "未命名課程";
  // 一般班級顯示班號；資源班、社團等非一般班級的班號看不出是什麼班，改顯示班名。
  const useName = SCHOOL_CONFIG.showClassNameInCells || isIrregularClassCode(lesson.classCode);
  const className = useName && lesson.classLabel ? lesson.classLabel : lesson.classCode || lesson.classLabel;
  const lines = [className, course, lesson.teacherName || "未指定教師"];
  // 協同授課：在上課教師下方標示其他協同教師。
  if (lesson.coTeaching) {
    const others = (lesson.coTeachingTeacherNames ?? []).filter((name) => name && name !== lesson.teacherName);
    if (others.length) lines.push(`協同：${others.join("、")}`);
  }
  return lines;
}

export function homeroomTeacherCodes(model, classCode) {
  return [...new Set((model?.lessonsByClass?.get(classCode) ?? [])
    .filter((lesson) => /班會|班級活動/.test(lesson.course ?? "") && lesson.teacherCode)
    .map((lesson) => lesson.teacherCode))];
}

export function sortDatedOverlays(overlays) {
  const unique = new Map();
  for (const overlay of overlays ?? []) {
    const lesson = overlay?.lesson ?? {};
    const key = [overlay?.date ?? "", overlay?.label ?? "", lesson.id ?? "", lesson.classCode ?? "", lesson.course ?? "", lesson.teacherCode ?? ""].join("|");
    if (!unique.has(key)) unique.set(key, overlay);
  }
  return [...unique.values()].sort((left, right) => {
    const dateOrder = String(left?.date ?? "").localeCompare(String(right?.date ?? ""));
    if (dateOrder) return dateOrder;
    return String(left?.label ?? "").localeCompare(String(right?.label ?? ""));
  });
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function createZip(files) {
  const encoder = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  const u16 = (value) => new Uint8Array([value & 255, (value >>> 8) & 255]);
  const u32 = (value) => new Uint8Array([value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255]);
  const append = (bytes) => { chunks.push(bytes); offset += bytes.length; };
  for (const { name, bytes } of files) {
    const nameBytes = encoder.encode(name);
    const crc = crc32(bytes);
    const start = offset;
    append(new Uint8Array([80, 75, 3, 4, 20, 0, 0, 8, 0, 0, 0, 0, 0, 0, ...u32(crc), ...u32(bytes.length), ...u32(bytes.length), ...u16(nameBytes.length), 0, 0]));
    append(nameBytes); append(bytes);
    central.push({ nameBytes, crc, size: bytes.length, start });
  }
  const centralStart = offset;
  for (const { nameBytes, crc, size, start } of central) {
    append(new Uint8Array([80, 75, 1, 2, 20, 0, 20, 0, 0, 8, 0, 0, 0, 0, 0, 0, ...u32(crc), ...u32(size), ...u32(size), ...u16(nameBytes.length), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u32(start)]));
    append(nameBytes);
  }
  const centralSize = offset - centralStart;
  append(new Uint8Array([80, 75, 5, 6, 0, 0, 0, 0, ...u16(central.length), ...u16(central.length), ...u32(centralSize), ...u32(centralStart), 0, 0]));
  return new Blob(chunks, { type: "application/zip" });
}
