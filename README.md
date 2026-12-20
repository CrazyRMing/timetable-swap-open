# 調代課協作 Timetable Swap

給學校教師用的**單頁調代課工具**：選教師與日期範圍，在同一張週課表上完成「選擇方案 → 詢問 → 確認」。支援**調課、代課、互代、最多五角的連鎖多角調**，並處理跑班、分組、協同授課、單雙週、第八節與週六課。

純靜態網站（原生 JS，不用框架、不需後端與帳號）。調代課安排自動存在使用者自己的瀏覽器，可下載／上傳 JSON 備份。

> 範本資料是虛構的「示範高中」。真實課表含教師姓名，只放自己電腦，**不會也不可以**提交到 repo。

## 線上範例

虛構的「示範高中」資料，可直接操作（不會上傳任何資料，安排只存在你的瀏覽器）：

- <https://timetable-swap.pages.dev/>

## 粉絲專頁

更新消息與使用分享：[粉絲專頁](https://www.facebook.com/profile.php?id=61597837557350)

## 教學影片

點一下即可下載觀看（中文旁白與字幕，虛構示範資料）：

- [如何使用](https://github.com/CrazyRMing/timetable-swap-open/releases/download/tutorial-videos/1-how-to-use.mp4)（5:43）
- [如何部署到自己的學校](https://github.com/CrazyRMing/timetable-swap-open/releases/download/tutorial-videos/2-how-to-deploy.mp4)（2:50）
- [用 Muse 部署](https://github.com/CrazyRMing/timetable-swap-open/releases/download/tutorial-videos/3-deploy-with-muse.mp4)（4:02）

## 三分鐘試用

```bash
git clone https://github.com/CrazyRMing/timetable-swap-open
cd timetable-swap-open
npm run serve        # 開 http://localhost:5180/
npm test             # 跑全部自我檢查（site/tools/assert-*）
```

不需要 `npm install`（沒有任何依賴）。需要 Node.js 20 以上。

## 導入到你的學校：交給你的 AI agent

**你只需要提供學校的課表（檔案或網址）**，其餘讓你的 AI agent 照 [AGENTS.md](AGENTS.md) 完成。可以直接這樣對 agent 說：

> 請依這個 repo 的 AGENTS.md，幫我的學校架設調代課網站。這是我們學校的課表：〈檔案或網址〉。

課表網站限校內 IP 時，雲端 agent 連不到：先在校內電腦用本地 AI agent 把課表抓下來，再把檔案交給 agent 部署。

agent 會自己：

1. 把課表轉成網站用的 `schedules.local.json`（有現成的網頁式線上課表與 PDF 教師大表轉換器，其他來源會自己寫）。
2. 到[高級中等學校課程計畫平臺](https://course.k12ea.gov.tw/courseinformation/indexStu01.asp)查你學校的**課程計畫書**（國中小改看[學校課程計畫](docs/改造成你的學校.md#國中小的課程計畫)），評估選修、跑班、分組、協同與技職專業科目，填好 `school-config.js`。
3. 排查資料（總數對照、班級／教師雙視角交叉比對、衝突檢查）。
4. 依你學校的規定**擴充調課規則**（`candidateFilters`，見 [擴充調課規則](docs/擴充調課規則.md)）。
5. 跑檢查、實際操作，並回報「用了什麼資料、驗證了什麼、哪些是估計、需要你確認什麼」。

細節：[改造成你的學校](docs/改造成你的學校.md)。

**上線後發現課表、調代課規則或結果有錯**：直接請你的 AI agent（例如 Muse、Claude Code、Codex）修復，告訴它哪一堂課、看到什麼、應該怎樣。修好後要重新發布，網站才會更新。

## 文件地圖

| 想做什麼 | 讀 |
|---|---|
| 給 AI agent 的入口與規則 | [AGENTS.md](AGENTS.md) |
| 導入新學校（含 agent 作業提示） | [docs/改造成你的學校.md](docs/改造成你的學校.md) |
| 加入學校專屬的調課規則 | [docs/擴充調課規則.md](docs/擴充調課規則.md) |
| 課表資料格式 | [docs/資料格式說明.md](docs/資料格式說明.md) |
| 跑班、分組、協同、第八節等規則 | [docs/課堂類型與調課規則.md](docs/課堂類型與調課規則.md) |
| 上線給老師用：預設發布到你的 AI 平台內建網頁（Artifact、Sites…），或部署成「知道網址才打得開」的網站 | [docs/部署到不公開網址.md](docs/部署到不公開網址.md) |
| 部署成 GitHub Pages（只適合虛構範本） | [docs/部署到GitHub-Pages.md](docs/部署到GitHub-Pages.md) |
| 怎麼判讀課表、查課程計畫 | [docs/課表判讀技巧.md](docs/課表判讀技巧.md) |
| 課表資料怎麼排查 | [docs/課表資料排查方法.md](docs/課表資料排查方法.md) |
| 各校和範本的差異 | [schools/](schools/) |
| 流程、狀態色、版面的具體規格 | [docs/產品行為與視覺規格.md](docs/產品行為與視覺規格.md) |
| 設計與工程原則（做別的網頁也能用） | [docs/通用網頁風格與原則.md](docs/通用網頁風格與原則.md) |
| 未來規劃：連接動態週課表、即時規劃 | [docs/規劃-即時課表連接.md](docs/規劃-即時課表連接.md) |
| 未來規劃：電子郵件通知與詢問信 | [docs/規劃-電子郵件通知與詢問信.md](docs/規劃-電子郵件通知與詢問信.md) |
| 還缺什麼、哪裡可以幫忙 | [docs/路線圖.md](docs/路線圖.md) |

## 一起把它變強

教務、教學組、排課老師、各科教師、資訊老師、開發者都歡迎。**不會寫程式也可以**：用 Issue 描述你學校的真實規則，就是最有價值的貢獻。見 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 支持作者

這個專案免費給學校與老師使用。如果它幫你省下了時間，歡迎自願贊助作者持續維護：<https://portaly.cc/CrazyRM/support>

贊助出於自願，不構成商業授權，也不換取客製服務或優先支援；商業使用請見 [COMMERCIAL.md](COMMERCIAL.md)。

## 授權與標示

- 授權：[PolyForm Noncommercial License 1.0.0](LICENSE)。**學校與教育機構、教師個人、非營利組織可免費使用與修改；商業使用需先取得著作權人明確授權**，見 [COMMERCIAL.md](COMMERCIAL.md)。
- 這是「原始碼公開」（source-available），不是 OSI 定義的開源授權。
- **使用時必須**：保留 [LICENSE](LICENSE) 與 [NOTICE](NOTICE) 的版權聲明；公開部署的網站保留頁尾的作者與來源連結；發表以本專案為基礎的成果時註明來源。

Copyright © 2026 超狂阿明 — <https://github.com/CrazyRMing/timetable-swap-open>
