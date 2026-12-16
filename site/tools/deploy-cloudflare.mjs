// 把 site/public 部署到 Cloudflare Pages，網址用隨機名稱（知道網址的人才打得開，搜尋引擎不收錄）。
// 用法：node site/tools/deploy-cloudflare.mjs [--name 既有專案名]
// 登入方式二選一：(1) 使用者先在自己的終端機執行 `npx wrangler login`（瀏覽器授權）；(2) 設定環境變數 CLOUDFLARE_API_TOKEN（權限：Cloudflare Pages: Edit）與 CLOUDFLARE_ACCOUNT_ID。
// 金鑰只放環境變數，不要寫進任何檔案或貼進對話。
// 第一次執行會用 npx 下載 wrangler（等於安裝套件），請先取得使用者同意。
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const siteDir = fileURLToPath(new URL("../", import.meta.url));
const publicDir = `${siteDir}public`;
const nameFlag = process.argv.indexOf("--name");
const existing = nameFlag > 0 ? process.argv[nameFlag + 1] : "";

const html = readFileSync(`${publicDir}/index.html`, "utf8");
if (!html.includes('name="robots" content="noindex') || !existsSync(`${publicDir}/robots.txt`)) {
  console.error("index.html 的 noindex 或 robots.txt 不見了：不公開網址靠它避免被搜尋引擎收錄。"); process.exit(1);
}
if (!html.includes("site-credit")) { console.error("頁尾作者標示不見了（授權要求保留）。"); process.exit(1); }
if (existsSync(`${publicDir}/schedules.local.json`)) {
  // 真實課表：導入完成閘門沒過不准部署；選了 Google 網域登入就要從 auth/ 部署，這支工具只部署靜態檔，會讓登入閘門消失。
  if (existsSync(fileURLToPath(new URL("../../auth/wrangler.toml", import.meta.url)))) {
    console.error("已設定 Google 網域登入（auth/wrangler.toml）：請照 docs/Google登入限定網域.md 從 auth/ 部署。這支工具不帶登入閘門，用它部署等於不設防。"); process.exit(1);
  }
  const gate = spawnSync(process.execPath, [fileURLToPath(new URL("./assert-adoption.mjs", import.meta.url))], { encoding: "utf8" });
  if (gate.status !== 0) { process.stderr.write(gate.stderr || gate.stdout); console.error("導入流程沒完成，不部署。"); process.exit(1); }
  console.log("將部署：真實課表 schedules.local.json（導入完成閘門已通過）");
} else console.log("注意：沒有 schedules.local.json，將部署虛構範本課表。");

// 隨機名稱：12 位小寫英數，猜不到。用 Cloudflare Pages 的預設網域 *.pages.dev：網址只有專案名，不含帳號子網域
// （workers.dev 的網址會帶帳號子網域，改它會影響帳號下所有 Worker，所以不用）；不要綁自訂網域（子網域會出現在公開憑證紀錄）。
// 新版 wrangler 預設把 Pages 轉送到 Workers 靜態資源；建立專案時加 --force 才會建成真正的 Pages 專案（只有建立那一次需要）。
const name = existing || `tt-${randomBytes(9).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "x").slice(0, 12)}`;
const wrangler = (args, options = {}) => spawnSync("npx", ["--yes", "wrangler", ...args], { encoding: "utf8", shell: process.platform === "win32", ...options });
const show = (result) => { process.stdout.write(result.stdout ?? ""); process.stderr.write(result.stderr ?? ""); return result.status === 0; };
if (wrangler(["whoami"]).status !== 0) { console.error("尚未登入 Cloudflare：請使用者執行 `npx wrangler login`，或設定 CLOUDFLARE_API_TOKEN 與 CLOUDFLARE_ACCOUNT_ID。見 docs/部署到不公開網址.md"); process.exit(1); }
if (!existing && !show(wrangler(["pages", "project", "create", name, "--production-branch", "main", "--force"]))) process.exit(1);
if (!show(wrangler(["pages", "deploy", publicDir, "--project-name", name, "--branch", "main"]))) process.exit(1);
console.log(`
完成。名稱：${name}
網址：https://${name}.pages.dev/  （只告訴需要的老師；更新時加 --name ${name}）`);
