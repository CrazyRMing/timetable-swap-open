// 授權要求保留的作者標示：LICENSE 有 Required Notice、NOTICE 存在、頁尾有作者與來源連結，且頁尾標示不受 school-config 改掉。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const url = read("../../NOTICE").match(/Source: (\S+)/)?.[1];
assert.ok(url?.startsWith("https://github.com/"), "NOTICE 需有 Source 網址");
const firstLine = read("../../LICENSE").split("\n")[0];
assert.ok(firstLine.startsWith("Required Notice: Copyright") && firstLine.includes("超狂阿明") && firstLine.includes(url), "LICENSE 第一行需有 Required Notice 與來源網址");
const html = read("../public/index.html");
assert.ok(html.includes(`href="${url}"`) && html.includes("超狂阿明"), "index.html 頁尾需有作者與來源連結");
assert.ok(read("../public/app.js").includes(".site-footer span:not(.site-credit)"), "app.js 改寫頁尾時不可動到作者標示");
const about = read("../public/about.html");
assert.ok(about.includes(`href="${url}"`) && about.includes("PolyForm Noncommercial") && about.includes("使用規範"), "about.html 需有原始 repo 連結、授權與使用規範");
for (const page of [html, about]) assert.ok(page.includes('src="./logo.png"') && page.includes('alt="超狂阿明 LOGO"') && page.includes("All rights reserved.") && page.includes('href="mailto:'), "頁首要有 LOGO，頁尾要有版權聲明與可點的聯絡信箱");
assert.ok(html.includes('href="./about.html"') && html.includes('class="site-about"'), "index.html 頁尾需連到關於本服務");
console.log("attribution ok");
