// 網頁式線上課表查詢（用下拉選單切換班級的那一類）：全自動爬取班級課表（不需要使用者手動貼程式碼）。
//
// 用法：node site/tools/adapters/webtable-crawl.mjs <課表頁網址> <輸出的原始檔.json> [--anonymize]
//   課表頁網址：學校「線上課表查詢」頁（網址含 ?sc=…）。
//   --anonymize：把教師姓名換成「教師001…」代號再輸出（要先試跑、或不想留下姓名時用）。
//
// 需要 Playwright（本 repo 不內建，用到時再裝）。在 repo 之外的暫存資料夾執行：
//   npm i playwright && npx playwright install chromium
// 然後「就在那個暫存資料夾裡」執行本程式（程式會從你執行 node 的目錄尋找 playwright）：
//   node <repo 路徑>/site/tools/adapters/webtable-crawl.mjs <網址> <輸出檔>
// 之後接 webtable-classtable-to-schedule.mjs 轉成 schedules.json，再用 validate-schedule.mjs 驗證。
//
// 說明：頁面內的爬取邏輯與 webtable-scrape-console.js 相同（那支是手動貼進主控台的備用版），
// 兩邊要改請一起改。真實姓名的資料請勿提交到公開 repo（輸出檔放在 tmp/ 等已被排除的位置）。
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

// 先從本程式所在的位置找 playwright；找不到再從「執行 node 的目錄」找（ESM 不認 NODE_PATH）。
async function loadPlaywright() {
  // playwright 是 CommonJS 套件：用 import() 載入時，chromium 可能在 default 底下。
  const pick = (module) => (module.chromium ? module : module.default?.chromium ? module.default : null);
  try {
    const found = pick(await import("playwright"));
    if (found) return found;
  } catch { /* 繼續找 */ }
  try {
    const resolved = createRequire(path.join(process.cwd(), "noop.js")).resolve("playwright");
    return pick(await import(pathToFileURL(resolved).href));
  } catch {
    return null;
  }
}

const [url, outPath, ...flags] = process.argv.slice(2);
const anonymize = flags.includes("--anonymize");
if (!url || !outPath) {
  console.error("用法：node webtable-crawl.mjs <課表頁網址> <輸出的原始檔.json> [--anonymize]");
  process.exit(2);
}
const playwright = await loadPlaywright();
if (!playwright) {
  console.error("找不到 playwright。請在一個暫存資料夾執行：npm i playwright && npx playwright install chromium，然後在那個資料夾裡執行本程式。");
  process.exit(2);
}
const { chromium } = playwright;

// 在頁面內執行：逐班切換下拉選單、讀取課表格子（與 webtable-scrape-console.js 同一套邏輯）。
async function scrapeInPage(shouldAnonymize) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const classDropdown = $("#classNo").data("kendoDropDownList");
  await wait(6000); // 頁面剛載入時太早打開，清單不會載入
  for (let i = 0; i < 40 && !classDropdown.dataSource.data().length; i += 1) {
    if (i % 8 === 0) classDropdown.open(); // 班級清單要打開下拉選單才會載入；沒反應就再打開一次
    await wait(500);
  }
  classDropdown.close();
  const items = classDropdown.dataSource.data().toJSON();
  if (!items.length) throw new Error("班級清單是空的：頁面結構可能不同，請確認這是網頁式的線上課表查詢頁。");
  const term = $("#TermTabYearTerm").data("kendoDropDownList").text();
  const visibleTable = () => [...document.querySelectorAll("table[class*=\"TimeTableMediumRegion\"]")].find((table) => table.offsetParent && table.rows.length >= 8);
  const aliases = new Map();
  const alias = (name) => {
    if (!shouldAnonymize) return name;
    if (!aliases.has(name)) aliases.set(name, `教師${String(aliases.size + 1).padStart(3, "0")}`);
    return aliases.get(name);
  };
  const parseCell = (item) => [...item.querySelectorAll(".SubjectDisplay")].map((subject) => {
    let box = subject;
    while (box.parentElement && box.parentElement !== item && box.parentElement.querySelectorAll(".SubjectDisplay").length === 1) box = box.parentElement;
    return {
      course: subject.textContent.trim(),
      teachers: [...box.querySelectorAll(".teacherDisplay")].map((element) => element.textContent.trim()).filter(Boolean).map(alias),
      room: [...box.querySelectorAll("[class*=tableClassroomI]")].map((element) => element.textContent.trim())[0] || "",
    };
  }).filter((entry) => entry.course);

  const classes = [];
  const errors = [];
  let times = [];
  for (let i = 0; i < items.length; i += 1) {
    console.log(`進度 ${i + 1}/${items.length}`);
    try {
      classDropdown.value(items[i].Value);
      classDropdown.trigger("change");
      await wait(2600);
      const table = visibleTable();
      if (!table) { errors.push({ i, reason: "沒有表格" }); continue; }
      const cells = [...table.querySelectorAll(".timeTableItem")].map((item) => ({
        weekday: Number(item.dataset.weekday),
        section: Number(item.dataset.section),
        entries: parseCell(item),
      }));
      if (!times.length) times = [...table.rows].slice(1).map((row) => [...row.cells].slice(-6).slice(0, 2).map((cell) => cell.innerText.trim()));
      classes.push({ code: String(items[i].Item.ClassNo), label: items[i].DisplayText, className: items[i].Item.ClassName, cells });
    } catch (error) {
      errors.push({ i, reason: String(error).slice(0, 80) });
    }
  }
  return { term, fetchedAt: new Date().toISOString().slice(0, 10), times, classes, errors, anonymized: shouldAnonymize };
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  // 頁面內每爬完一班會印一行進度，這裡轉印到終端機。
  page.on("console", (message) => { if (message.text().startsWith("進度")) process.stdout.write(`\r${message.text()}   `); });
  console.log("開啟課表頁…");
  // 不等「網路閒置」（有分析腳本的網站可能永遠不閒置），改成等到下拉選單元件準備好。
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => window.$ && window.$("#classNo").data("kendoDropDownList"), null, { timeout: 60000 });
  console.log("開始爬取各班課表（約 2 分鐘）…");
  const data = await page.evaluate(scrapeInPage, anonymize);
  process.stdout.write("\n");
  mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  writeFileSync(outPath, JSON.stringify(data));
  console.log(`完成：${data.classes.length} 班，${data.errors.length} 個錯誤${anonymize ? "（教師姓名已代號化）" : ""} → ${outPath}`);
  if (data.errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
