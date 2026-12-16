import { readFile } from "node:fs/promises";

const files = Object.fromEntries(await Promise.all([
  ["app", "public/app.js"],
  ["index", "public/index.html"],
  ["style", "public/style.css"],
].map(async ([key, path]) => [key, await readFile(path, "utf8")])));

const checks = [
  ["主週課表持續掛載", files.app.includes('renderWeeklyBoard($("weeklyBoard"), $("weekTabs"));')],
  ["課務面板固定操作列", files.index.includes('id="bottomBackButton"') && files.index.includes('id="saveSelectionButton"')],
  ["處理方式列與週課表標題同層，展開時跨滿", files.index.includes('class="workbench-top"') && files.index.includes('id="workbenchTools"') && files.index.indexOf('class="workbench-top"') < files.index.indexOf('id="workbenchTools"') && files.style.includes("grid-template-columns: minmax(0, 1fr) minmax(280px, .95fr);") && files.style.includes(".workbench-top:has(.filter-group[open])")],
  ["移除大型處理方式標題並保留可收合篩選", !files.index.includes("選擇這堂課的處理方式") && files.index.includes('class="processing-toolbar"') && files.index.includes('<details class="filter-group"><summary>星期</summary>') && files.index.includes('<details class="filter-group"><summary>教師</summary>')],
  ["課務工具列不再使用大浮動面板", files.style.includes("position: static !important") && files.style.includes(".task-view-filters")],
  ["只有選取課務顯示外框", files.style.includes(".weekly-board .board-cell.active-task") && files.style.includes(".board-cell.related-task { box-shadow: none; }") && files.app.includes("displayTask && task && displayTask.id === task.id")],
  ["調課候選不重複顯示處理方式", files.app.includes('candidate.type === "調課" ? "" : candidate.type') && files.app.includes("const optionMeta")],
  ["教師搜尋自動選第一筆", files.app.includes("availableTeachers().find((teacher) => teacher.name.includes(search) || teacher.code.includes(search))")],
  ["日期只用點課程跳出的合法日期日曆", !files.app.includes('data-plan-date-input') && files.app.includes("function promptPlanDate")],
  ["黃色方案可選單一最終方案", files.app.includes("selectedProposalCandidates.length") && files.app.includes("candidates.length === 1")],
  ["黃色方案可切換對方週課表", files.app.includes("state.boardTeacherCode") && files.app.includes("boardTeacherCode === state.currentTeacherCode")],
  ["黃色單一方案自動切換教師週課表", files.app.includes("function proposalBoardTeacherCode") && files.app.includes("state.boardTeacherCode = proposalBoardTeacherCode(proposal)")],
  ["對方週課表保留目前課務標記", files.app.includes("related-task") && files.app.includes("目前課務")],
  ["撤回方案回到本人週課表", files.app.includes('if (status === "reverted" || status === "failed")') && files.app.includes("state.boardTeacherCode = state.currentTeacherCode")],
  ["綠色方案只顯示一個放棄鍵", files.app.includes('discardButton.hidden = !proposal || proposal.status === "confirmed"')],
];

const failed = checks.filter(([, passed]) => !passed);
for (const [label, passed] of checks) console.log(`${passed ? "PASS" : "FAIL"} ${label}`);
if (failed.length) process.exit(1);
