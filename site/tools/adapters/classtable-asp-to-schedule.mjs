// ASP 框架版線上課表查詢（網址結尾是 classtable.asp、頁面分上下框架的那一類）：直接抓班級與教師課表，轉成本網站的 schedules.json。
//
// 用法：node site/tools/adapters/classtable-asp-to-schedule.mjs <classtable.asp 網址> <輸出 schedules.json> [學校名稱] [--term 115,1] [--anonymize]
//   --term：學期代碼（下拉選單的值，例如 115,1）；省略時用網站預設選取的學期。
//   --anonymize：教師姓名換成「教師001…」代號再輸出（試跑、或不想留下姓名時用）。
//
// 不需要瀏覽器或 Playwright：這類網站的查詢結果是伺服器直接產生的 HTML（Big5 編碼），用 Node 內建的 fetch 就能取得。
//   1. GET top.asp：學期（#ddlTerm）、班級（#s1）、教師（#s2）三個下拉選單的選項就是完整清單。
//   2. GET down.asp?sqlstr=<班級代碼>&type=class&yt=<學期>，教師課表則是 type=teacher、sqlstr=<教師代碼>。
//   3. 解析 table#classTable：表頭列給星期順序（可能是 六…一 的反向排列，一定要照表頭對應，不可假設順序），
//      每一列的 td.tdHeader2 是節次名稱（晨讀、第一節…）、td.tdHeader3 是時間，td.tdColumn 依序是各星期的格子。
//   4. 格子內：a.course 是課名，緊接的 span「(兼)」「(代)」是標記，其餘連結是教師（班級課表）或班級（教師課表）。
// 教師課表直接抓教師頁（不是由班級反推），所以跨班的選修課也會在。
//
// 輸出含教師姓名：放在 tmp/ 或 *.local.json 等已被排除的位置，不要提交到公開 repo。
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DAY_ORDER = ["一", "二", "三", "四", "五", "六", "日"];
const text = (html) => String(html ?? "")
  .replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, " ")
  .replace(/&nbsp;|&emsp;|&ensp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/\s+/g, " ").trim();

// 下拉選單的選項（值、文字）；不含「請選擇」那一筆。
export function selectOptions(html, id) {
  const start = html.search(new RegExp(`<select[^>]*id="${id}"`, "i"));
  if (start < 0) return [];
  const body = html.slice(start, html.indexOf("</select>", start));
  return [...body.matchAll(/<option([^>]*)>([^<]*)/gi)]
    .map(([, attrs, label]) => ({ value: (/value="([^"]*)"/i.exec(attrs) ?? [])[1] ?? "", label: text(label), selected: /selected/i.test(attrs) }))
    .filter((option) => option.value && option.value !== "aaa");
}

// 一格裡的課：[{ course, mark, others: [教師或班級] }]
export function parseCell(html) {
  const groups = [];
  // 課名連結外面還包了一層 span／font，所以只找連結本身和「(兼)」這種標記，依出現順序處理。
  for (const [, attrs, inner, mark] of String(html).matchAll(/<a([^>]*)>([\s\S]*?)<\/a>|<span[^>]*>\s*[(（]([^)）<]{1,6})[)）]\s*<\/span>/gi)) {
    if (mark) {
      if (groups.length) groups.at(-1).mark = mark.trim();
      continue;
    }
    const value = text(inner);
    if (!value) continue;
    if (/class="course"/i.test(attrs)) groups.push({ course: value, mark: "", others: [] });
    else {
      if (!groups.length) groups.push({ course: "", mark: "", others: [] });
      groups.at(-1).others.push(value);
    }
  }
  if (!groups.length && text(html)) groups.push({ course: text(html), mark: "", others: [] }); // 沒有連結的純文字格
  return groups;
}

// 一張課表：{ title, days: [星期名稱…（依一、二…排好）], periods: [{ name, time, cells: {星期: html} }] }
export function parseTimetable(html) {
  const start = html.search(/id="classTable"/i);
  if (start < 0) throw new Error("找不到 table#classTable：網址或學期可能不對");
  const table = html.slice(start, html.indexOf("</table>", start));
  const title = text((/class="view_title"[^>]*>([\s\S]*?)<\/span>/i.exec(html) ?? [])[1]);
  const rows = table.split(/<tr[^>]*>/i).slice(1).map((row) => [...row.matchAll(/<t[dh]([^>]*)>([\s\S]*?)<\/t[dh]>/gi)].map(([, attrs, inner]) => ({ cls: (/class="([^"]*)"/i.exec(attrs) ?? [])[1] ?? "", html: inner })));
  const header = rows.find((cells) => cells.filter((cell) => DAY_ORDER.includes(text(cell.html))).length >= 5);
  if (!header) throw new Error("找不到星期表頭");
  const columnDays = header.map((cell) => text(cell.html)).filter((name) => DAY_ORDER.includes(name));
  const periods = [];
  for (const cells of rows) {
    const nameCell = cells.find((cell) => /(^|\s)tdHeader2(\s|$)/.test(cell.cls));
    if (!nameCell) continue;
    const dayCells = cells.filter((cell) => /(^|\s)tdColumn(\s|$)/.test(cell.cls));
    const timeCell = cells.find((cell) => /(^|\s)tdHeader3(\s|$)/.test(cell.cls));
    periods.push({
      name: text(nameCell.html).replace(/\s/g, ""),
      time: text(timeCell?.html).replace(/\s*︴\s*/g, " ~ "),
      cells: Object.fromEntries(columnDays.map((day, index) => [day, dayCells[index]?.html ?? ""])),
    });
  }
  return { title, days: DAY_ORDER.filter((day) => columnDays.includes(day)), periods };
}

// 班級與教師課表 → schedules.json。classes/teachers：[{ code, name, table }]
export function buildSchedule({ classes, teachers, term, termLabel, school, fetchedAt }) {
  const node = (kind, { code, name, table }, toEntries) => ({
    code,
    label: `${code}｜${name}`,
    kind,
    schedule: { days: table.days.map((day) => ({ name: day, periods: table.periods.map((period) => ({ period: period.name, time: period.time, entries: toEntries(parseCell(period.cells[day])) })) })) },
  });
  // 協同授課：同一門課有兩位老師時，各拆成一筆（和其他轉換器一致）。
  const classEntries = (groups) => groups.flatMap(({ course, mark, others }) => (others.length ? others : [""]).map((teacher) => ({ course, mark, teacher })));
  const teacherEntries = (groups) => groups.flatMap(({ course, mark, others }) => (others.length ? others : [""]).map((cls) => ({ class: cls, course, mark })));
  return {
    meta: { term, term_label: termLabel, school, source: "ASP 框架版線上課表查詢（班級與教師課表皆直接取得）", fetched_at: fetchedAt },
    classes: classes.map((item) => node("class", item, classEntries)),
    teachers: teachers.map((item) => node("teacher", item, teacherEntries)),
    extensions: { weekCalendar: { anchorDate: "2026-08-31", anchorWeek: 1, rule: "測試用；請依學校行事曆修正第 1 週的週一日期。" } },
  };
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name) => { const index = args.indexOf(name); return index < 0 ? null : args.splice(index, name === "--term" ? 2 : 1)[1] ?? true; };
  const anonymize = Boolean(flag("--anonymize"));
  const termArg = flag("--term");
  const [pageUrl, outputPath, school = "（未填學校名稱）"] = args;
  if (!pageUrl || !outputPath) {
    console.error("用法：node classtable-asp-to-schedule.mjs <classtable.asp 網址> <輸出 schedules.json> [學校名稱] [--term 115,1] [--anonymize]");
    process.exit(2);
  }
  const big5 = new TextDecoder("big5");
  let cookie = "";
  const get = async (path) => {
    const response = await fetch(new URL(path, pageUrl), { headers: cookie ? { cookie } : {} });
    if (!response.ok) throw new Error(`${response.status} ${path}`);
    const setCookie = response.headers.get("set-cookie");
    if (setCookie && !cookie) cookie = setCookie.split(";")[0];
    await new Promise((resolve) => setTimeout(resolve, 200)); // 放慢速度，別造成學校主機負擔
    return big5.decode(await response.arrayBuffer());
  };
  const top = await get("top.asp");
  const terms = selectOptions(top, "ddlTerm");
  const term = termArg && termArg !== true ? termArg : (terms.find((option) => option.selected) ?? terms.at(-1))?.value;
  if (!term) throw new Error("找不到學期選單（#ddlTerm）");
  const split = (label) => label.split("｜").at(-1).trim();
  const fetchAll = async (options, type) => {
    const out = [];
    for (const [index, option] of options.entries()) {
      const table = parseTimetable(await get(`down.asp?sqlstr=${encodeURIComponent(option.value)}&type=${type}&selArrange=R&selWindow=Left&yt=${encodeURIComponent(term)}`));
      out.push({ code: option.value, name: split(option.label), table });
      if ((index + 1) % 20 === 0 || index + 1 === options.length) console.log(`${type}：${index + 1}/${options.length}`);
    }
    return out;
  };
  const classes = await fetchAll(selectOptions(top, "s1"), "class");
  let teachers = await fetchAll(selectOptions(top, "s2"), "teacher");
  // 整學期沒有課的教師不放進來（選單上常有已離職或行政人員）。
  teachers = teachers.filter(({ table }) => table.periods.some((period) => Object.values(period.cells).some((html) => parseCell(html).length)));
  const [year, semester] = term.split(",");
  const schedule = buildSchedule({ classes, teachers, term, termLabel: `${year}學年度第${semester}學期`, school, fetchedAt: new Date().toISOString().slice(0, 10) });
  if (anonymize) {
    const alias = new Map(schedule.teachers.map((teacher, index) => [teacher.label.split("｜")[1], `教師${String(index + 1).padStart(3, "0")}`]));
    for (const teacher of schedule.teachers) teacher.label = `${teacher.code}｜${alias.get(teacher.label.split("｜")[1])}`;
    for (const cls of schedule.classes) for (const day of cls.schedule.days) for (const period of day.periods) for (const entry of period.entries) entry.teacher = alias.get(entry.teacher) ?? (entry.teacher ? "教師（未列名）" : "");
  }
  writeFileSync(outputPath, JSON.stringify(schedule, null, 1) + "\n");
  console.log(`完成：${schedule.classes.length} 班、${schedule.teachers.length} 位教師 → ${outputPath}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main().catch((error) => { console.error(error.message); process.exit(1); });
