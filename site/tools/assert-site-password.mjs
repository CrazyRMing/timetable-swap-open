// 網站進入密碼：沒設定就直接進；first-use＝第一次輸入的密碼成為密碼，之後要相同才進得去；也可以指定固定密碼。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const source = app.match(/function siteGateDecision[\s\S]*?\r?\n\}\r?\n/)?.[0];
assert.ok(source, "找不到 siteGateDecision");
const decide = new Function(`${source}; return siteGateDecision;`)();

assert.equal(decide("", "", "x"), "open", "沒設定：不用密碼");
assert.equal(decide("first-use", "", "aaa"), "set", "第一次：輸入的就成為密碼");
assert.equal(decide("first-use", "aaa", "aaa"), "ok", "之後輸入相同密碼：進得去");
assert.equal(decide("first-use", "aaa", "bbb"), "wrong", "之後輸入不同密碼：擋下");
assert.equal(decide("abc123", "", "abc123"), "ok", "固定密碼");
assert.equal(decide("abc123", "zzz", "zzz"), "wrong", "固定密碼不看瀏覽器裡存的值");
assert.ok(/passSiteGate\(\)\.then\(start\)/.test(app), "要先過密碼才載入課表");
console.log("site password ok");
