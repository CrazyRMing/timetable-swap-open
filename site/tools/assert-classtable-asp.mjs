// ASP 框架版課表的解析：星期要照表頭對應（可能反向排列）、課名外層包 span 也要認得、(兼) 是標記、協同授課拆成兩筆。
import assert from "node:assert/strict";
import { buildSchedule, parseCell, parseTimetable, selectOptions } from "./adapters/classtable-asp-to-schedule.mjs";

const course = (name, mark = "") => `<span class="focus"><a class="course" onclick="x">${name}</a></span>${mark ? `<span style="color:#408080">(${mark})</span>` : ""}<br />`;
const link = (name) => `<a href="javascript:void(0);" onclick="y">${name}</a><br />`;
const page = `<span class="view_title" style="display:none">測試 班級課表</span>
<table id="classTable" class="classTable">
<tr><td class="tdHeader edge_L">六</td><td class="tdHeader">五</td><td class="tdHeader">四</td><td class="tdHeader">三</td><td class="tdHeader">二</td><td class="tdHeader">一</td><td class="tdHeader">&nbsp;</td></tr>
<tr><td class="tdColumn edge_L">&nbsp;</td><td class="tdColumn">${course("英語")}${link("教師甲")}</td><td class="tdColumn">&nbsp;</td><td class="tdColumn">&nbsp;</td><td class="tdColumn">&nbsp;</td><td class="tdColumn">${course("生物", "兼")}${link("教師乙")}${link("教師丙")}</td><td class="tdHeader3">08:10<br />&emsp;︴<br>09:00</td><td class="tdHeader2">第<br />一<br />節<br /></td></tr>
</table>`;

const table = parseTimetable(page);
assert.deepEqual(table.days, ["一", "二", "三", "四", "五", "六"], "星期依一、二…排好");
assert.equal(table.periods[0].name, "第一節");
assert.equal(table.periods[0].time, "08:10 ~ 09:00");
assert.match(table.periods[0].cells["五"], /英語/, "表頭是 六…一 時，第二欄是星期五");
assert.deepEqual(parseCell(table.periods[0].cells["一"]), [{ course: "生物", mark: "兼", others: ["教師乙", "教師丙"] }], "課名外層包 span 也要抓到；(兼) 是標記");
assert.deepEqual(parseCell("&nbsp;"), [], "空格沒有課");

const schedule = buildSchedule({ classes: [{ code: "101", name: "一年一班", table }], teachers: [], term: "115,1", termLabel: "115學年度第1學期", school: "測試", fetchedAt: "" });
const monday = schedule.classes[0].schedule.days[0].periods[0].entries;
assert.deepEqual(monday.map((entry) => entry.teacher), ["教師乙", "教師丙"], "協同授課拆成兩筆");
assert.equal(schedule.classes[0].label, "101｜一年一班");

const top = `<select id="s1"><option value="aaa">請選擇班級<option value="101">101｜一年一班<option value="102" selected="selected">102｜一年二班</select>`;
assert.deepEqual(selectOptions(top, "s1").map((option) => [option.value, option.selected]), [["101", false], ["102", true]], "選單不含「請選擇」");
console.log("classtable asp ok");
