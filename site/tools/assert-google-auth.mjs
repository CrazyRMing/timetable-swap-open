// Google 登入閘門：只放行指定網域、簽章正確、未過期、發給本站用戶端 ID 的 token；沒登入拿不到任何檔案；沒設定時一律擋下。
import assert from "node:assert/strict";
import { handle, verifyIdToken } from "../../auth/functions/_middleware.js";

const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const keys = [{ ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" }];
const b64 = (value) => Buffer.from(value).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 3600;
const good = { iss: "https://accounts.google.com", aud: "client-1", exp, email: "t@school.edu.tw", email_verified: true, hd: "school.edu.tw" };
async function sign(claims, header = { alg: "RS256", kid: "k1" }) {
  const data = `${b64(JSON.stringify(header))}.${b64(JSON.stringify(claims))}`;
  return `${data}.${b64(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(data)))}`;
}
const options = { clientId: "client-1", domain: "school.edu.tw", keys };
const verify = async (claims, header) => verifyIdToken(await sign(claims, header), options);

assert.equal((await verify(good))?.email, "t@school.edu.tw", "學校帳號通過");
assert.equal(await verify({ ...good, email: "someone@gmail.com" }), null, "個人 Gmail 擋下");
assert.equal(await verify({ ...good, email: "t@evil-school.edu.tw" }), null, "相似網域擋下");
assert.equal(await verify({ ...good, email: "t@school.edu.tw.evil.com" }), null, "網域要完全相同");
assert.equal(await verify({ ...good, email_verified: false }), null, "未驗證信箱擋下");
assert.equal(await verify({ ...good, hd: undefined }), null, "用學校信箱註冊的一般 Google 帳號（沒有 hd）擋下");
assert.equal(await verify({ ...good, aud: "other-client" }), null, "別的網站拿到的 token 擋下");
assert.equal(await verify({ ...good, iss: "https://evil.example" }), null, "發行者不對擋下");
assert.equal(await verify({ ...good, exp: exp - 7200 }), null, "過期擋下");
assert.equal(await verify(good, { alg: "none", kid: "k1" }), null, "alg none 擋下");
const [head, , signature] = (await sign({ ...good, email: "someone@gmail.com" })).split(".");
assert.equal(await verifyIdToken(`${head}.${b64(JSON.stringify(good))}.${signature}`, options), null, "竄改內容後簽章不符");

const env = { GOOGLE_CLIENT_ID: "client-1", ALLOWED_DOMAIN: "school.edu.tw" };
const run = (path, init = {}, environment = env) => handle({ request: new Request(`https://site.test${path}`, init), env: environment, next: async () => new Response("SECRET-SCHEDULE") }, async () => keys);
for (const path of ["/", "/schedules.json", "/schedules.local.json", "/app.js"]) {
  const response = await run(path);
  assert.equal(response.status, 401, `${path} 沒登入要擋`);
  assert.ok(!(await response.text()).includes("SECRET-SCHEDULE"));
}
assert.equal((await run("/schedules.json", {}, {})).status, 503, "沒設定環境變數：一律擋下");
const cookie = `__Host-tt_id=${await sign(good)}`;
assert.equal(await (await run("/schedules.json", { headers: { cookie } })).text(), "SECRET-SCHEDULE", "登入後拿得到");
const login = async (claims, origin = "https://site.test") => run("/__auth/login", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ credential: await sign(claims) }) });
const ok = await login(good);
assert.equal(ok.status, 204);
assert.match(ok.headers.get("set-cookie"), /HttpOnly.*SameSite=Lax/);
assert.equal((await login({ ...good, email: "x@gmail.com" })).status, 403, "非學校帳號不給 cookie");
assert.equal((await login(good, "https://evil.example")).status, 403, "跨站送出的登入擋下");
// 指定的個人帳號：整個信箱完全相同才放行
const withFriend = { ...env, ALLOWED_EMAILS: " Me.Private@gmail.com , " };
const as = async (email, extra = {}) => (await run("/schedules.json", { headers: { cookie: `__Host-tt_id=${await sign({ ...good, email, ...extra })}` } }, withFriend)).status;
assert.equal(await as("me.private@gmail.com"), 200, "指定帳號放行（不分大小寫）");
assert.equal(await as("other@gmail.com"), 401, "其他 Gmail 仍擋下");
assert.equal(await as("xme.private@gmail.com"), 401, "只有部分相同不算");
assert.equal(await as("me.private@gmail.com", { email_verified: false }), 401);
assert.equal(await as("t@school.edu.tw"), 200, "學校帳號照舊");
assert.ok((await (await run("/")).text()).includes("hd:"), "沒有指定帳號時提示只選學校帳號");
const friendPage = await (await run("/", {}, withFriend)).text();
assert.ok(!friendPage.includes("hd:") && !friendPage.includes("gmail"), "有指定帳號時不限帳號選擇，也不洩漏名單");
// 只用指定帳號、不填網域：名單外的人一律擋下，包括沒有 hd、網域是空字串的帳號
const onlyList = { GOOGLE_CLIENT_ID: "client-1", ALLOWED_EMAILS: "a@gmail.com,t@school.edu.tw" };
const listed = async (claims, environment = onlyList) => (await run("/schedules.json", { headers: { cookie: `__Host-tt_id=${await sign({ ...good, ...claims })}` } }, environment)).status;
assert.equal(await listed({ email: "a@gmail.com", hd: undefined }), 200, "名單內的帳號放行");
assert.equal(await listed({ email: "t@school.edu.tw" }), 200);
assert.equal(await listed({ email: "other@school.edu.tw" }), 401, "同校但不在名單也擋下");
for (const email of ["b@gmail.com", "x@", "@", ""]) assert.equal(await listed({ email, hd: undefined }), 401, `「${email}」不在名單要擋下`);
for (const ALLOWED_DOMAIN of ["", "  ", "@"]) assert.equal(await listed({ email: "x@", hd: "" }, { GOOGLE_CLIENT_ID: "client-1", ALLOWED_DOMAIN }), 503, "網域與名單都空：一律擋下");
const listPage = await (await run("/", {}, onlyList)).text();
assert.ok(listPage.includes("管理者指定的 Google 帳號") && !listPage.includes("<strong>@") && !listPage.includes("hd:") && !listPage.includes("a@gmail"), "只用名單時的登入頁說明，不洩漏名單");
// 網域內排除的帳號（例如純數字的學生帳號）
const noStudents = { ...options, blocked: "^[0-9]+$" };
const who = async (email, extra = {}) => verifyIdToken(await sign({ ...good, email }), { ...noStudents, ...extra });
assert.equal(await who("1120345@school.edu.tw"), null, "純數字帳號擋下");
assert.ok(await who("t123@school.edu.tw"), "含英文字的帳號放行");
assert.ok(await who("wang@school.edu.tw"));
assert.ok(await who("12345@school.edu.tw", { emails: ["12345@school.edu.tw"] }), "指名放行優先");
assert.equal(await who("wang@school.edu.tw", { blocked: "(" }), null, "規則寫錯時一律擋下");
// 入學年開頭的學生帳號
const entry = async (local) => verifyIdToken(await sign({ ...good, email: `${local}@school.edu.tw` }), { ...options, blocked: "^(1[0-9]{2}|200)" });
for (const local of ["1150001", "100123", "115abc", "199999", "2001234"]) assert.equal(await entry(local), null, `${local} 是學生帳號`);
for (const local of ["wang", "t115", "2010001", "0912345", "99001", "god"]) assert.ok(await entry(local), `${local} 要放行`);
console.log("google auth ok");
