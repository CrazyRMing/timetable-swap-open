// 回報問題：網站沒有後端，也不會自己把任何資料傳出去。使用者看過要寄的全部內容、勾選同意後，
// 用自己的信箱寄給作者或本站管理者（school-config 的 bugReportEmail）。
export const AUTHOR_EMAIL = "crazyrm05@gmail.com"; // 與 about.html 的聯絡信箱相同
const MAILTO_LIMIT = 1800; // 網址太長時多數郵件軟體會截斷或打不開

const errors = [];
const remember = (message) => { errors.push(`${new Date().toISOString()} ${String(message).slice(0, 300)}`); errors.splice(0, errors.length - 5); };
globalThis.addEventListener?.("error", (event) => remember(event.message));
globalThis.addEventListener?.("unhandledrejection", (event) => remember(event.reason?.message ?? event.reason));

// 只放使用者勾選的項目。
export function buildBugReport({ description, time, version, environment, context, errorLog, arrangement }) {
  const lines = ["【調代課網站問題回報】", `時間：${time}`, `網站版本：${version}`, "", "問題描述：", String(description ?? "").trim() || "（未填寫）"];
  if (environment) lines.push("", "［瀏覽器與畫面］", ...environment);
  if (context) lines.push("", "［當時的操作畫面］", ...context);
  if (errorLog) lines.push("", "［錯誤訊息］", ...(errorLog.length ? errorLog : ["（沒有記錄到錯誤）"]));
  if (arrangement) lines.push("", "［調代課安排（含教師姓名）］", arrangement);
  return lines.join("\n");
}

export function mailtoUrl(to, report) {
  const link = (body) => `mailto:${to}?subject=${encodeURIComponent("調代課網站問題回報")}&body=${encodeURIComponent(body)}`;
  const full = link(report);
  if (full.length <= MAILTO_LIMIT) return { url: full, complete: true };
  return { url: link("（內容較長，已複製到剪貼簿：請在這裡貼上，或附上下載的回報檔。）\n"), complete: false };
}

// getContext()／getArrangement() 由 app.js 提供；save(blob, 檔名) 沿用網站的下載方式。
export function setupBugReport({ siteEmail, version, getContext, getArrangement, save }) {
  const menu = document.querySelector(".header-more-menu");
  if (!menu) return;
  const open = document.createElement("button");
  open.type = "button";
  open.className = "button button-secondary";
  open.textContent = "回報問題";
  menu.append(open);

  open.addEventListener("click", () => {
    open.closest("details")?.removeAttribute("open");
    const dialog = document.createElement("dialog");
    dialog.className = "app-dialog bug-report";
    // 有本站管理者時預設只寄給他；寄給程式作者（校外）要自己勾。
    const to = (value, label, checked) => `<label class="check"><input type="checkbox" name="to" value="${value}"${checked ? " checked" : ""}> ${label}</label>`;
    const include = (name, label) => `<label class="check"><input type="checkbox" name="${name}"> ${label}</label>`;
    dialog.innerHTML = `<form method="dialog"><h2>回報問題</h2>
<fieldset><legend>回報給（可兩邊都寄）</legend>${siteEmail ? to("site", "本站管理者（學校內部的資料或設定問題）", true) : ""}${to("author", "程式作者（網站功能問題，校外）", !siteEmail)}</fieldset>
<label class="field">發生什麼事？<textarea name="description" rows="4" placeholder="做了什麼、看到什麼、原本預期什麼"></textarea></label>
<fieldset><legend>要附上哪些資料（可不勾）</legend>${include("environment", "瀏覽器、螢幕大小")}${include("context", "目前選的教師代碼、課務與處理方式")}${include("errorLog", "網站記錄到的錯誤訊息")}${include("arrangement", "整份調代課安排（<strong>含教師姓名</strong>，重現問題最有用）")}</fieldset>
<label class="field">即將寄出的全部內容<textarea name="preview" rows="7" readonly></textarea></label>
<label class="check"><input type="checkbox" name="consent"> 我已看過上面的內容，同意寄給所選的對象</label>
<p class="help-copy" role="status"></p>
<div class="dialog-actions"><button value="cancel" class="button button-secondary">關閉</button><button type="button" class="button button-secondary" data-act="copy" disabled>複製內容</button><button type="button" class="button button-secondary" data-act="file" disabled>下載回報檔</button><button type="button" class="button button-primary" data-act="mail" disabled>用 Email 寄出</button></div></form>`;
    const form = dialog.querySelector("form");
    const field = (name) => form.querySelector(`[name="${name}"]`);
    const status = form.querySelector("[role=status]");
    const time = new Date().toLocaleString("zh-TW", { hour12: false });
    const report = () => {
      const context = getContext();
      return buildBugReport({
        description: field("description").value,
        time,
        version,
        environment: field("environment").checked ? [`瀏覽器：${navigator.userAgent}`, `視窗：${innerWidth}×${innerHeight}`] : null, // 不放網址：學校站是不公開網址
        context: field("context").checked ? context : null,
        errorLog: field("errorLog").checked ? errors : null,
        arrangement: field("arrangement").checked ? getArrangement() : null,
      });
    };
    const recipients = () => [...form.querySelectorAll('[name="to"]:checked')].map((input) => (input.value === "site" ? siteEmail : AUTHOR_EMAIL)).join(",");
    const refresh = (event) => {
      if (event && event.target.name !== "consent") field("consent").checked = false; // 內容改了要重新同意
      field("preview").value = report();
      // 含教師姓名的整份安排只能寄給校內的本站管理者，不能寄到校外的程式作者。
      const leaksNames = field("arrangement").checked && form.querySelector('[name="to"][value="author"]').checked;
      status.textContent = leaksNames ? "整份調代課安排含教師姓名，只能寄給本站管理者；寄給程式作者請取消勾選這一項。" : "";
      form.querySelectorAll("[data-act]").forEach((button) => { button.disabled = !field("consent").checked || !recipients() || leaksNames; });
    };
    const copy = async () => { try { await navigator.clipboard.writeText(field("preview").value); return true; } catch { return false; } };
    form.addEventListener("input", refresh);
    form.addEventListener("click", async (event) => {
      const act = event.target.closest("[data-act]")?.dataset.act;
      const email = recipients();
      if (!act || !field("consent").checked || !email) return;
      if (act === "copy") status.textContent = (await copy()) ? `已複製。請寄到 ${email}` : "無法自動複製，請在預覽框全選後複製。";
      if (act === "file") {
        await save(new Blob([field("preview").value], { type: "text/plain;charset=utf-8" }), `問題回報_${new Date().toISOString().slice(0, 10)}.txt`);
        status.textContent = `已下載，請把檔案寄到 ${email}`;
      }
      if (act === "mail") {
        const { url, complete } = mailtoUrl(email, field("preview").value);
        if (!complete) await copy();
        location.href = url;
        status.textContent = `${complete ? "已開啟郵件軟體，按寄出才會送出。" : "內容較長，已複製：請在信件裡貼上後寄出。"}沒有跳出郵件軟體時，請按「複製內容」寄到 ${email}`;
      }
    });
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    refresh();
    dialog.showModal();
  });
}
