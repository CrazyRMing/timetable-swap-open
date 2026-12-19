# Google 登入：限定學校網域或指定帳號（Cloudflare Pages）

只讓 `@你的學校網域` 的 Google 帳號，或你指定的 Google 帳號打開網站；其他人拿不到任何檔案（含課表檔）。**給校內同仁使用時建議用這個做法。**部署帳號可以是個人帳號。不需要信用卡、沒有使用者人數上限（受 Pages Functions 免費請求額度限制），也不需要任何密鑰。

## 步驟

1. **建立 OAuth 用戶端 ID**（使用者自己做；Google Cloud Console，任何 Google 帳號都可以）
   - 建專案 → OAuth 同意畫面（學校帳號建專案選「內部」；個人帳號只能選「外部」，完成後要按「發布」）。
   - 憑證 → 建立 OAuth 用戶端 ID → 網頁應用程式 → **已授權的 JavaScript 來源**填網站網址（例如 `https://你的專案.pages.dev`，不要加路徑）。重新導向 URI 不用填。
   - 記下用戶端 ID（不是秘密；用不到用戶端密鑰）。
2. **設定**：把 `auth/wrangler.toml.example` 複製成 `auth/wrangler.toml`，填專案名、`GOOGLE_CLIENT_ID`，再選誰能登入：整個學校填 `ALLOWED_DOMAIN`；**只給指定的人**就刪掉 `ALLOWED_DOMAIN`、只填 `ALLOWED_EMAILS`；兩個都填＝學校網域加上名單。`ALLOWED_EMAILS = "a@gmail.com,b@gmail.com"`（完整信箱、逗號分隔）；應用程式在「測試中」時，這些帳號可能還要加到 Google 的測試使用者。學生帳號和老師同網域時，用 `BLOCKED_ACCOUNT_PATTERN` 擋掉：例如學生帳號以入學年開頭，`'^(1[0-9]{2}|200)'` 會擋掉開頭是 100～200 的帳號（依學校的帳號規則調整，先向學校確認老師帳號不會被擋到）。這個檔案已在 `.gitignore`。
3. **部署**：先在 repo 根目錄跑 `npm test`，**全部通過（含導入完成閘門）才部署**；再到 `auth/` 目錄執行 `npx wrangler pages deploy`（正式站加 `--branch main`）。
4. **驗收**（四項都要符合）
   - 沒登入直接開 `/schedules.json`、`/app.js` → 得到登入頁（401），看不到內容。
   - 用非學校帳號登入 → 被拒絕。
   - 用學校帳號（或名單內的帳號）登入 → 看得到網站。只用名單時，再拿一個名單外的帳號確認會被拒絕。
   - **舊的部署網址**（每次部署都有一個 `雜湊.專案.pages.dev`）沒有這道閘門的仍然打得開：要刪掉啟用登入前的舊部署（刪除前先取得使用者同意）。

## 注意

- 之後**每次部署都要從 `auth/` 目錄執行**；若改用 `deploy-cloudflare.mjs` 部署同一個專案，閘門會消失。
- 登入有效 1 小時（Google 簽發的 ID token 期限），過期後重新整理會再出現登入頁；安排存在瀏覽器裡，不會遺失。登出：開 `/__auth/logout`。
- 學校的 Google 管理員若封鎖第三方應用程式，老師會看到「已封鎖存取權（`access_not_configured`）」，照 [Workspace 管理者審核流程](Workspace管理者審核流程.md) 申請放行。
- 沒設定環境變數時，網站一律回 503（寧可打不開，不放行）。
- 程式在 `auth/functions/_middleware.js`，檢查在 `site/tools/assert-google-auth.mjs`。
