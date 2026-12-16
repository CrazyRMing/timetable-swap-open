// 回報問題：沒勾的資料不可出現；太長時不可把內容塞進網址（會被截斷）；預設不勾任何附加資料。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUTHOR_EMAIL, buildBugReport, mailtoUrl } from "../public/bug-report.js";

const base = { description: "下載沒反應", time: "2026/11/26", version: "v", environment: null, context: null, errorLog: null, arrangement: null };
const minimal = buildBugReport(base);
assert.match(minimal, /下載沒反應/);
for (const section of ["瀏覽器與畫面", "操作畫面", "錯誤訊息", "調代課安排"]) assert.ok(!minimal.includes(section), `沒勾就不可出現：${section}`);
const full = buildBugReport({ ...base, environment: ["瀏覽器：X"], context: ["教師代碼：001"], errorLog: [], arrangement: '{"a":1}' });
for (const text of ["瀏覽器：X", "教師代碼：001", "沒有記錄到錯誤", '{"a":1}']) assert.ok(full.includes(text));

assert.equal(mailtoUrl("a@b.c", minimal).complete, true);
const long = mailtoUrl("a@b.c", "問".repeat(3000));
assert.equal(long.complete, false);
assert.ok(long.url.length < 1800 && long.url.startsWith("mailto:a@b.c?"));

const source = readFileSync(new URL("../public/bug-report.js", import.meta.url), "utf8");
assert.ok(!/include = \(name, label\)[^\n]*checked/.test(source), "附加資料預設不勾");
assert.ok(source.includes('to("site", "本站管理者（學校內部的資料或設定問題）", true)') && source.includes(', !siteEmail)') && source.includes('.join(",")'), "有本站管理者時預設只寄給他，作者可另外勾選同時寄");
assert.ok(/leaksNames = field\("arrangement"\)\.checked && [^\n]*value="author"/.test(source) && source.includes("|| leaksNames"), "含姓名的安排不可寄給校外作者");
assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(source), "回報不可由網站自行傳送");
assert.ok(!source.includes("location.origin") && !/網址：\$\{location/.test(source), "回報內容不可帶出不公開的網站網址");
const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const context = appSource.slice(appSource.indexOf("getContext: () => {"), appSource.indexOf("getArrangement:"));
assert.ok(context.includes('startsWith("ext-")') && context.includes("maskTeacherNames(state.model, task.lesson.course)") && !context.includes("displayLines"), "操作畫面資訊不可帶出教師姓名（外聘教師代碼、協同名單）");
const about = new URL("../public/about.html", import.meta.url);
try { assert.ok(readFileSync(about, "utf8").includes(AUTHOR_EMAIL), "作者信箱要和 about.html 一致"); } catch (error) { if (error.code !== "ENOENT") throw error; }
console.log("bug report ok");
