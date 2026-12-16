// 跑 site/tools 下所有 assert-*.mjs（在 site/ 目錄執行）；任何一個失敗就以非 0 結束。
// 新增規則時，把檢查寫成 assert-*.mjs 放進來即可。
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const toolsDir = fileURLToPath(new URL("./", import.meta.url));
const siteDir = fileURLToPath(new URL("../", import.meta.url));
const files = readdirSync(toolsDir).filter((name) => /^assert-.*\.mjs$/.test(name)).sort();
let failed = 0;
for (const name of files) {
  const result = spawnSync(process.execPath, [`${toolsDir}${name}`], { cwd: siteDir, encoding: "utf8" });
  const ok = result.status === 0;
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) console.log((result.stderr || result.stdout).split("\n").slice(0, 8).join("\n"));
}
console.log(`${files.length - failed}/${files.length} 通過`);
process.exit(failed ? 1 : 0);
