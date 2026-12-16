// 網頁式線上課表：爬「教師檢視」，供 webtable-crosscheck.mjs 與班級檢視資料交叉比對用。
// 用法（同 webtable-crawl.mjs：在裝有 playwright 的暫存資料夾執行）：
//   node webtable-teacher-view-crawl.mjs <課表頁網址> <輸出的教師檢視.json>
// 輸出：[{ name: "709 王小明", cells: [[星期, 節次, "班級 課名 教室"], …] }, …]。含真實姓名，請放在 tmp/ 等被排除的位置。
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const [url, outPath] = process.argv.slice(2);
if (!url || !outPath) { console.error("用法：node webtable-teacher-view-crawl.mjs <課表頁網址> <輸出.json>"); process.exit(2); }
const { chromium } = createRequire(path.join(process.cwd(), "noop.js"))("playwright");
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => window.$ && window.$("#classNo").data("kendoDropDownList"), null, { timeout: 60000 });
  await page.waitForTimeout(6000); // 太早打開下拉選單，清單不會載入
  const result = await page.evaluate(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const dropdown = $("#teacherNo").data("kendoDropDownList");
    for (let i = 0; i < 60 && !dropdown.dataSource.data().length; i += 1) { if (i % 8 === 0) dropdown.open(); await wait(500); }
    dropdown.close();
    const out = [];
    for (const item of dropdown.dataSource.data().toJSON()) {
      if (!item.Value) continue;
      dropdown.value(item.Value); dropdown.trigger("change"); await wait(2600);
      const table = [...document.querySelectorAll("table[class*=\"TimeTableMediumRegion\"]")].find((t) => t.offsetParent && t.rows.length >= 8);
      if (!table) { out.push({ name: item.DisplayText, error: "沒有表格" }); continue; }
      out.push({ name: item.DisplayText, cells: [...table.querySelectorAll(".timeTableItem")].map((cell) => [Number(cell.dataset.weekday), Number(cell.dataset.section), cell.innerText.replace(/\s+/g, " ").trim()]).filter((cell) => cell[2]) });
    }
    return out;
  });
  writeFileSync(outPath, JSON.stringify(result));
  console.log(`完成：${result.length} 位教師 → ${outPath}`);
} finally { await browser.close(); }
