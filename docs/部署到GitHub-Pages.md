# 部署到 GitHub Pages

網站是純靜態（所有路徑都是相對路徑），可以直接放到 GitHub Pages，網址形如 `https://<帳號>.github.io/<repo 名>/`。

## 先看這個警告：Pages 是公開網站

Pages 發布的任何檔案，**全世界都看得到**。所以：

| 內容 | 能用 GitHub Pages 嗎 |
|---|---|
| 虛構範本（`schedules.json`）做示範站 | 可以，這個 repo 的預設 |
| 真實課表，但教師姓名已換成代號（`webtable-crawl.mjs --anonymize`） | **不要**。班級、節次、科目的組合仍能回推是哪位老師 |
| **真實課表含教師姓名** | **不要**。教師姓名是個資；公開 repo 或公開 Pages 都不行 |

要給學校內部用、含真實姓名的版本，請看 [部署到不公開網址](部署到不公開網址.md)（知道網址才打得開，agent 可自動部署），或放在**有存取控制的地方**，例如：學校內網或自己的伺服器、Cloudflare Pages ＋ Cloudflare Access、Netlify／Vercel 的密碼保護、GitHub Enterprise 的私人 Pages。網站只要把 `schedules.local.json` 和其他檔案放在一起即可（網站會優先讀它）。

## 一、示範站（5 步）

1. 把 repo 推到你的 GitHub（可以是 fork）。
2. 到 repo 的 **Settings → Pages → Build and deployment → Source**，選 **GitHub Actions**。
3. 到 **Actions → Deploy demo to GitHub Pages → Run workflow** 手動執行（測試由 CI workflow 在每次推送時跑；若想推送就自動發布，把 pages.yml 的 `on:` 加回 `push: branches: [main]`）。
4. 到 **Actions** 分頁看 `Deploy demo to GitHub Pages` 是否成功；網址會顯示在 workflow 結果與 Settings → Pages。
5. 開網址，應看到「示範高中調代課協作」與虛構課表；頁尾保留作者與來源連結（授權要求）。

本機先預覽：`npm run serve`，開 <http://localhost:5180/>。

## 二、學校自己的版本

含真實課表的版本**不要**放 GitHub Pages（公開網站）。教師姓名換成代號也一樣：班級、節次與科目的組合仍能回推是哪位老師。請改用 [部署到不公開網址](部署到不公開網址.md) 或有存取控制的地方（例如 Cloudflare Pages 搭配 [Google 登入限定網域](Google登入限定網域.md)）。

授權：學校自用免費；**保留頁尾作者與來源連結**；商業使用需授權（[COMMERCIAL.md](../COMMERCIAL.md)）。

## 常見問題

- **頁面空白或「課表載入失敗」**：到 Settings → Pages 確認 Source 是 GitHub Actions；用瀏覽器開發者工具看 `schedules.json` 有沒有 404。
- **主控台出現 `schedules.local.json` 的 404**：正常。網站先找真實課表檔，沒有才用 `schedules.json`。
- **更新課表後沒變**：Pages 有快取，強制重新整理；或確認 workflow 有成功。
- **想用自訂網域**：在 Settings → Pages 設定；不需要改程式。
