// 網頁式線上課表查詢（用下拉選單切換班級的那一類）：逐班爬取班級課表，完成後下載成一個 JSON 檔。
// 給「使用者自己」在瀏覽器主控台執行（本檔不含任何個資，也不會上傳資料到任何地方）。
//
// 使用方式：
//   1. 用瀏覽器打開學校的「線上課表查詢」頁（網址有 ?sc=… 的那個），等頁面載入完成。
//   2. 先用滑鼠點一下「班級」下拉選單再關起來（這樣才會載入班級清單）。
//   3. 按 F12 打開主控台（Console），把本檔全部內容貼上、按 Enter。
//   4. 等約 2 分鐘（41 個班級）。標題會顯示進度；完成後瀏覽器會下載 webtable-raw.json。
//   5. 把下載的檔案放到指定位置，交給下一步的轉換程式（webtable-classtable-to-schedule.mjs）。
//
// 注意：下載的檔案含教師姓名。真實課表不要提交到公開 repo。
(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const classDropdown = $("#classNo").data("kendoDropDownList");
  const items = classDropdown.dataSource.data().toJSON();
  if (!items.length) {
    alert("班級清單是空的：請先用滑鼠點一下「班級」下拉選單再關起來，然後重新貼上腳本。");
    return;
  }
  const term = $("#TermTabYearTerm").data("kendoDropDownList").text();
  const visibleTable = () => [...document.querySelectorAll("table[class*=\"TimeTableMediumRegion\"]")].find((table) => table.offsetParent && table.rows.length >= 8);
  const parseCell = (item) => [...item.querySelectorAll(".SubjectDisplay")].map((subject) => {
    let box = subject;
    while (box.parentElement && box.parentElement !== item && box.parentElement.querySelectorAll(".SubjectDisplay").length === 1) box = box.parentElement;
    return {
      course: subject.textContent.trim(),
      teachers: [...box.querySelectorAll(".teacherDisplay")].map((element) => element.textContent.trim()).filter(Boolean),
      room: [...box.querySelectorAll("[class*=tableClassroomI]")].map((element) => element.textContent.trim())[0] || "",
    };
  }).filter((entry) => entry.course);

  const classes = [];
  const errors = [];
  let times = [];
  for (let i = 0; i < items.length; i += 1) {
    document.title = `爬取中 ${i + 1}/${items.length}`;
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

  const payload = { term, fetchedAt: new Date().toISOString().slice(0, 10), times, classes, errors };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "webtable-raw.json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  document.title = `完成：${classes.length} 班，${errors.length} 個錯誤`;
})();
