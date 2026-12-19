// 紫色（色相 250–320）只留給多角調：全局視角與匯出圖的其他方案都不可用紫色，免得撞色。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../public/style.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const isPurple = (hex) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  const max = Math.max(r, g, b), delta = max - Math.min(r, g, b);
  if (delta < 0.04) return false; // 灰
  const hue = 60 * (max === r ? ((g - b) / delta + 6) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4);
  return hue >= 250 && hue <= 320;
};
const rules = [...css.matchAll(/\.office-route\.office-(swap|mutual|substitute|multi)(?:-\d)? \{ background: (#[0-9a-f]{6}); \}/g)];
assert.equal(rules.length, 17, "8 調課＋4 互代＋1 代課＋4 多角調");
for (const [, type, hex] of rules) assert.equal(isPurple(hex), type === "multi", `${type} ${hex}`);
assert.equal(new Set(rules.map(([, , hex]) => hex)).size, rules.length, "每一種底色都不同");
const list = (name) => app.match(new RegExp(`const ${name} = \\[([^\\]]+)\\]`))[1].match(/#[0-9a-f]{6}/g);
assert.ok(list("colors").every((hex) => !isPurple(hex)) && list("multiColors").every(isPurple), "匯出圖也一樣");
console.log("OFFICE_COLORS_OK");
