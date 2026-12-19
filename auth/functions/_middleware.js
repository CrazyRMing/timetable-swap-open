// Cloudflare Pages 登入閘門（選用）：只有指定網域或指定的 Google 帳號能拿到網站的任何檔案（含課表檔）。
// 做法見 docs/Google登入限定網域.md。不需要任何密鑰：cookie 裡放的就是 Google 簽發的 ID token，
// 每一次請求都在伺服器端重新驗簽章、發行者、用戶端 ID、有效期限（Google 給 1 小時）、信箱網域。
// 環境變數（都不是秘密）：GOOGLE_CLIENT_ID，加上 ALLOWED_DOMAIN（例如 school.edu.tw）或 ALLOWED_EMAILS 至少一項。沒設定＝一律擋下。
// 選用 BLOCKED_ACCOUNT_PATTERN：網域內要擋掉的帳號（比對 @ 前面那段的正規表達式，例如 ^(1[0-9]{2}|200)＝以入學年 100～200 開頭的學生帳號）；
//   ALLOWED_EMAILS 指名的帳號不受它限制。寫錯的正規表達式＝一律擋下。
// ALLOWED_EMAILS：指定放行的帳號（可單獨使用，不填網域＝只有名單上的人能用），逗號分隔、整個信箱完全相同才算（例如 someone@gmail.com）。

const COOKIE = "__Host-tt_id";
const CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
let certCache = { keys: [], expires: 0 };

async function googleKeys() {
  if (Date.now() < certCache.expires) return certCache.keys;
  const response = await fetch(CERTS_URL);
  if (!response.ok) throw new Error("無法取得 Google 公鑰");
  const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get("cache-control") ?? "")?.[1] ?? 300);
  certCache = { keys: (await response.json()).keys, expires: Date.now() + maxAge * 1000 };
  return certCache.keys;
}

const decode = (part) => Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
const parseJson = (part) => JSON.parse(new TextDecoder().decode(decode(part)));

// 通過回傳 { email, exp }，任何一項不符回傳 null。
export async function verifyIdToken(token, { clientId, domain = "", emails = [], blocked = "", keys, now = Date.now() }) {
  try {
    const [head, body, signature, extra] = String(token ?? "").split(".");
    if (!signature || extra !== undefined || !clientId || !(domain || emails.length)) return null;
    const header = parseJson(head);
    if (header.alg !== "RS256") return null;
    const jwk = keys.find((key) => key.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decode(signature), new TextEncoder().encode(`${head}.${body}`)))) return null;
    const claims = parseJson(body);
    if (!["accounts.google.com", "https://accounts.google.com"].includes(claims.iss)) return null;
    if (claims.aud !== clientId) return null;
    if (!(Number(claims.exp) * 1000 > now)) return null;
    const email = String(claims.email ?? "").toLowerCase();
    const allowed = domain.trim().toLowerCase().replace(/^@/, "");
    if (claims.email_verified !== true || email.split("@").length !== 2) return null;
    const [local, host] = email.split("@");
    // hd＝Google Workspace 帳號所屬網域；只比對信箱後綴的話，用學校信箱註冊的一般 Google 帳號也會通過。
    if (!emails.includes(email) && (!allowed || host !== allowed || String(claims.hd ?? "").toLowerCase() !== allowed || (blocked && new RegExp(blocked).test(local)))) return null;
    return { email, exp: Number(claims.exp) };
  } catch {
    return null;
  }
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const NO_STORE = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow" };

function page(body, status) {
  return new Response(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>登入</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:14px;padding:16px;font-family:system-ui,"Noto Sans TC",sans-serif;background:#f6f9fb;color:#003153;text-align:center}p{margin:0;max-width:22rem;line-height:1.6}footer{font-size:.75rem;color:#5d6873}a{color:inherit}</style></head>
<body>${body}<footer><a href="https://github.com/CrazyRMing/timetable-swap-open" target="_blank" rel="noopener">超狂阿明 · timetable-swap-open</a></footer></body></html>`,
  { status, headers: { "content-type": "text/html; charset=utf-8", ...NO_STORE } });
}

function loginPage(clientId, domain, hasExtraAccounts) {
  const who = domain ? `<strong>@${escapeHtml(domain)}</strong> 的 Google 帳號${hasExtraAccounts ? "與管理者指定的帳號" : ""}` : "管理者指定的 Google 帳號";
  return page(`<h1>請用${domain ? "學校" : "指定的 Google "}帳號登入</h1>
<p>只有 ${who}能使用。</p>
<div id="button"></div><p id="message" role="alert"></p>
<script src="https://accounts.google.com/gsi/client" async onload="start()"></script>
<script>
function start(){
  google.accounts.id.initialize({client_id:${JSON.stringify(clientId)},${hasExtraAccounts ? "" : `hd:${JSON.stringify(domain)},`}callback:async({credential})=>{
    const response=await fetch("/__auth/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({credential})});
    if(response.ok) location.reload(); else document.getElementById("message").textContent="這個帳號不能使用，請改用${domain ? "學校" : "管理者指定的"}帳號。";
  }});
  google.accounts.id.renderButton(document.getElementById("button"),{theme:"outline",size:"large",text:"signin_with",locale:"zh-TW"});
}
</script>`, 401);
}

const sessionCookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

export async function handle({ request, env, next }, keysProvider = googleKeys) {
  const clientId = env.GOOGLE_CLIENT_ID;
  const domain = String(env.ALLOWED_DOMAIN ?? "").trim().replace(/^@/, "");
  const emails = String(env.ALLOWED_EMAILS ?? "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (!clientId || !(domain || emails.length)) return page("<h1>尚未設定登入</h1><p>網站管理者還沒填 GOOGLE_CLIENT_ID，以及 ALLOWED_DOMAIN 或 ALLOWED_EMAILS。</p>", 503);
  const url = new URL(request.url);
  const check = async (token) => verifyIdToken(token, { clientId, domain, emails, blocked: env.BLOCKED_ACCOUNT_PATTERN, keys: await keysProvider() });

  if (url.pathname === "/__auth/login") {
    if (request.method !== "POST" || request.headers.get("origin") !== url.origin) return new Response("Forbidden", { status: 403 });
    const { credential } = await request.json().catch(() => ({}));
    const user = await check(credential);
    if (!user) return new Response("Forbidden", { status: 403, headers: NO_STORE });
    return new Response(null, { status: 204, headers: { "set-cookie": sessionCookie(credential, Math.max(0, user.exp - Math.floor(Date.now() / 1000))), ...NO_STORE } });
  }
  if (url.pathname === "/__auth/logout") return new Response(null, { status: 302, headers: { location: "/", "set-cookie": sessionCookie("", 0) } });

  const token = (request.headers.get("cookie") ?? "").split(/;\s*/).find((item) => item.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!token || !(await check(token))) return loginPage(clientId, domain, emails.length > 0);
  const response = await next();
  const protectedResponse = new Response(response.body, response);
  protectedResponse.headers.set("cache-control", "private, no-store"); // 受保護的檔案不可被快取給別人
  return protectedResponse;
}

export const onRequest = (context) => handle(context);
