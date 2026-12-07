// HHKcar API v1.1.1 (2026-12-07) – Supabase Edge Function
// Auth: saját, HMAC-aláírt munkamenet-token (verify_jwt: false). Adatbázis: hhkcar séma, közvetlen Postgres-kapcsolat.
import postgres from "npm:postgres@3.4.4";

const VERSION = "1.1.1";
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 3, prepare: false, idle_timeout: 20, connect_timeout: 15 });
const APP_URL = (Deno.env.get("APP_URL") ?? "https://hhkcar.vercel.app").replace(/\/$/, "");
const MAIL_WEBHOOK_URL = Deno.env.get("MAIL_WEBHOOK_URL") ?? "";
const MAIL_WEBHOOK_TOKEN = Deno.env.get("MAIL_WEBHOOK_TOKEN") ?? "";

const TASK_TYPES = ["személyszállítás", "teherszállítás", "veszélyes anyag szállítás", "FE anyagszállítás", "egyéb"];
const VEHICLES = ["személygépjármű", "midibusz", "transporter", "mikrobusz", "busz", "teherautó"];
const PBKDF2_ITER = 120000;
const SESSION_HOURS = 12;
const MAX_FAILS = 5;
const LOCK_MIN = 15;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-client-info, apikey",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

// ---------- kripto ----------
const enc = new TextEncoder();
const toHex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function pbkdf2(secret: string, saltHex: string, iter: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveBits"]);
  return toHex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations: iter }, key, 256));
}
const safeEq = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
async function makeHash(secret: string) {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await pbkdf2(secret, salt, PBKDF2_ITER) };
}
let _hmacKey: CryptoKey | null = null;
async function hmacKey() {
  if (_hmacKey) return _hmacKey;
  let secret = Deno.env.get("SESSION_SECRET");
  if (!secret) {
    const base = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_DB_URL") ?? "hhkcar";
    secret = toHex(await crypto.subtle.digest("SHA-256", enc.encode("hhkcar-session|" + base)));
  }
  _hmacKey = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return _hmacKey;
}
async function signToken(payload: Record<string, unknown>) {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = b64u(new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode(body))));
  return `${body}.${sig}`;
}
async function verifyToken(token: string): Promise<Record<string, any> | null> {
  try {
    const [body, sig] = token.split(".");
    if (!body || !sig) return null;
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(), unb64u(sig), enc.encode(body));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
    if (!p.exp || p.exp < Date.now() / 1000) return null;
    return p;
  } catch { return null; }
}
function genPin(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  const pin = String(n).padStart(6, "0");
  return weakPin(pin) ? genPin() : pin;
}
function pickPin(v: unknown): string {
  return typeof v === "string" && /^\d{6}$/.test(v) && !weakPin(v) ? v : genPin();
}
function weakPin(p: string) {
  return /^(\d)\1{5}$/.test(p) || ["123456", "654321", "012345", "123123", "121212"].includes(p);
}

// ---------- segédek ----------
type Actor = { id: string; login_id: string; role: "master" | "dispatcher" | "user"; name: string | null; email: string | null; rank: string | null; org_unit: string | null; phone: string | null };
const label = (u: any): string => (u.name ? `${u.name} (${u.login_id})` : u.login_id);
const clean = (v: unknown, max = 300) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max) : "");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const fmtDT = (d: Date | string | null) => d ? new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(d)) : "–";
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 200;
const ipOf = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;
const HU_MONTHS = ["január", "február", "március", "április", "május", "június", "július", "augusztus", "szeptember", "október", "november", "december"];

async function audit(actor: { id?: string | null; label: string; role?: string | null }, action: string, targetType: string | null, targetId: string | null, summary: string, details: Record<string, unknown> = {}, ip: string | null = null) {
  await sql`insert into hhkcar.audit_log (actor_id, actor, role, action, target_type, target_id, summary, details, ip)
            values (${actor.id ?? null}, ${actor.label}, ${actor.role ?? null}, ${action}, ${targetType}, ${targetId}, ${summary}, ${sql.json(details as any)}, ${ip})`;
}

// ---------- levélküldés (n8n webhook → KTVK Gmail) ----------
async function sendMail(kind: string, to: string, subject: string, html: string, text: string) {
  let status = "sent", error: string | null = null;
  if (!MAIL_WEBHOOK_URL) { status = "not_configured"; error = "MAIL_WEBHOOK_URL nincs beállítva"; }
  else {
    try {
      const r = await fetch(MAIL_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(MAIL_WEBHOOK_TOKEN ? { "x-hhkcar-token": MAIL_WEBHOOK_TOKEN } : {}) },
        body: JSON.stringify({ to, subject, html, text, kind }),
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) { status = "failed"; error = `HTTP ${r.status}`; }
    } catch (e) { status = "failed"; error = String((e as Error).message ?? e).slice(0, 300); }
  }
  await sql`insert into hhkcar.mail_log (kind, to_addr, subject, status, error) values (${kind}, ${to}, ${subject}, ${status}, ${error})`;
  return { ok: status === "sent", status, error };
}

const C = { olive: "#645d45", sage: "#918867", sand: "#e4dfca", red: "#a43b26", gold: "#b5850f", navy: "#262a3d" };
function mailShell(title: string, inner: string, buttons = "") {
  return `<!doctype html><html lang="hu"><body style="margin:0;background:${C.sand};padding:24px 12px;font-family:Montserrat,Arial,Helvetica,sans-serif;color:${C.navy}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #d6d0b8">
<tr><td style="background:${C.olive};padding:22px 28px;color:#fff"><div style="font-family:Georgia,'Playfair Display',serif;font-size:24px;font-weight:bold">HHKcar</div><div style="font-size:12px;opacity:.85;letter-spacing:.08em;text-transform:uppercase">Gépjárműigénylés és diszpécserszolgálat</div></td></tr>
<tr><td style="padding:26px 28px"><h2 style="margin:0 0 14px;font-family:Georgia,serif;font-size:20px;color:${C.olive}">${esc(title)}</h2>${inner}${buttons}</td></tr>
<tr><td style="background:#f4f1e4;padding:14px 28px;font-size:11px;color:#6b6a5f">NKE HHK Katonai Távoktatási és Vizsgaközpont · Ez az üzenet automatikusan készült, kérjük, ne válaszoljon rá.</td></tr>
</table></td></tr></table></body></html>`;
}
const btn = (href: string, text: string, color: string) =>
  `<a href="${esc(href)}" style="display:inline-block;margin:6px 8px 0 0;padding:12px 22px;border-radius:10px;background:${color};color:#fff;text-decoration:none;font-weight:bold;font-size:14px">${esc(text)}</a>`;

function summaryPairs(r: any): [string, string][] {
  const eq = (r.equipment ?? []).map((e: any) => `${e.name}: ${e.qty} db`).join(", ");
  return [
    ["Igényszám", r.req_no],
    ["Feladat jellege", r.task_type === "egyéb" && r.task_type_other ? `egyéb – ${r.task_type_other}` : r.task_type],
    ["Igénylő / kapcsolattartó", [r.contact_rank, r.contact_name].filter(Boolean).join(" ") + ` (${r.contact_email})`],
    ["Szervezeti elem", r.org_unit],
    ["Kiállás helye", r.pickup_place],
    ["Kiállás ideje", fmtDT(r.pickup_at)],
    ["Menetvonal", r.route || "–"],
    ["Igénybevétel kezdete", fmtDT(r.use_start)],
    ["Igénybevétel vége", fmtDT(r.use_end)],
    ["Szállítandó személyek", String(r.passengers ?? 0)],
    ["Igényelt gépjármű", `${r.vehicle_type} × ${r.vehicle_count}`],
    ["Eszközök", eq || "–"],
    ["Megjegyzés", r.note || "–"],
    ["Telefonszám", r.phone || "–"],
  ];
}
const summaryHtml = (r: any) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">${summaryPairs(r).map(([k, v]) =>
    `<tr><td style="padding:7px 10px;border-bottom:1px solid #ece8d6;color:#6b6a5f;width:38%;vertical-align:top">${esc(k)}</td><td style="padding:7px 10px;border-bottom:1px solid #ece8d6;font-weight:600">${esc(v)}</td></tr>`).join("")}</table>`;
const summaryText = (r: any) => summaryPairs(r).map(([k, v]) => `${k}: ${v}`).join("\n");

// ---------- belépés / jogosultság ----------
async function authenticate(req: Request): Promise<Actor> {
  const h = req.headers.get("authorization") ?? "";
  const tok = h.startsWith("Bearer ") ? h.slice(7) : "";
  const p = await verifyToken(tok);
  if (!p || p.typ !== "sess") throw new HttpError(401, "A munkamenet lejárt, kérjük, jelentkezzen be újra.");
  const [u] = await sql`select id, login_id, role, name, email, rank, org_unit, phone, active from hhkcar.users where id = ${p.sub}`;
  if (!u || !u.active) throw new HttpError(401, "A hozzáférés nem aktív.");
  return u as unknown as Actor;
}
const needStaff = (a: Actor) => { if (a.role === "user") throw new HttpError(403, "Nincs jogosultsága ehhez a művelethez."); };
const needMaster = (a: Actor) => { if (a.role !== "master") throw new HttpError(403, "Ez a művelet csak a master számára érhető el."); };
const pubUser = (u: any) => ({ id: u.id, role: u.role, login_id: u.login_id, name: u.name, email: u.email, rank: u.rank, org_unit: u.org_unit, phone: u.phone });

let dummyHash: string | null = null;
async function login(body: any, req: Request) {
  const id = clean(body.id, 200).toLowerCase();
  const secret = typeof body.secret === "string" ? body.secret : "";
  if (!id || !secret) throw new HttpError(400, "Adja meg az azonosítót és a jelszót / PIN-kódot.");
  const ip = ipOf(req);
  const [u] = await sql`select * from hhkcar.users where login_id = ${id}`;
  if (!u) {
    dummyHash ??= await pbkdf2("x", "00".repeat(16), PBKDF2_ITER);
    await pbkdf2(secret, "00".repeat(16), PBKDF2_ITER);
    await audit({ label: id, role: null }, "login_failed", "user", null, "Sikertelen belépés (ismeretlen azonosító)", {}, ip);
    throw new HttpError(401, "Hibás azonosító vagy jelszó / PIN.");
  }
  if (!u.active) {
    await audit({ id: u.id, label: label(u), role: u.role }, "login_failed", "user", u.id, "Belépés inaktív fiókkal", {}, ip);
    throw new HttpError(403, "A hozzáférés le van tiltva. Forduljon a diszpécserhez.");
  }
  if (u.locked_until && new Date(u.locked_until) > new Date()) {
    const mins = Math.ceil((new Date(u.locked_until).getTime() - Date.now()) / 60000);
    throw new HttpError(429, `Túl sok sikertelen próbálkozás. Próbálja újra ${mins} perc múlva.`);
  }
  const ok = safeEq(await pbkdf2(secret, u.pass_salt, u.pass_iter), u.pass_hash);
  if (!ok) {
    const fails = u.failed_attempts + 1;
    const lock = fails >= MAX_FAILS;
    await sql`update hhkcar.users set failed_attempts = ${lock ? 0 : fails}, locked_until = ${lock ? new Date(Date.now() + LOCK_MIN * 60000) : null} where id = ${u.id}`;
    await audit({ id: u.id, label: label(u), role: u.role }, "login_failed", "user", u.id, lock ? `Sikertelen belépés – fiók ${LOCK_MIN} percre zárolva` : `Sikertelen belépés (${fails}/${MAX_FAILS})`, {}, ip);
    throw new HttpError(401, lock ? `Túl sok sikertelen próbálkozás, a fiók ${LOCK_MIN} percre zárolva.` : "Hibás azonosító vagy jelszó / PIN.");
  }
  await sql`update hhkcar.users set failed_attempts = 0, locked_until = null, last_login = now() where id = ${u.id}`;
  await audit({ id: u.id, label: label(u), role: u.role }, "login", "user", u.id, "Sikeres belépés", {}, ip);
  const token = await signToken({ typ: "sess", sub: u.id, role: u.role, exp: Math.floor(Date.now() / 1000) + SESSION_HOURS * 3600 });
  return { token, user: pubUser(u), expires_in: SESSION_HOURS * 3600 };
}

async function changePassword(a: Actor, body: any, req: Request) {
  const oldS = typeof body.old === "string" ? body.old : "";
  const next = typeof body.new === "string" ? body.new : "";
  const [u] = await sql`select * from hhkcar.users where id = ${a.id}`;
  if (!safeEq(await pbkdf2(oldS, u.pass_salt, u.pass_iter), u.pass_hash)) throw new HttpError(403, "A jelenlegi jelszó / PIN hibás.");
  if (a.role === "user") {
    if (!/^\d{6}$/.test(next)) throw new HttpError(400, "Az új PIN pontosan 6 számjegyből álljon.");
    if (weakPin(next)) throw new HttpError(400, "Túl könnyen kitalálható PIN, válasszon másikat.");
  } else if (next.length < 8) throw new HttpError(400, "Az új jelszó legalább 8 karakter legyen.");
  if (next === oldS) throw new HttpError(400, "Az új jelszó nem egyezhet a réginél.");
  const { salt, hash } = await makeHash(next);
  await sql`update hhkcar.users set pass_hash = ${hash}, pass_salt = ${salt}, pass_iter = ${PBKDF2_ITER}, pass_changed_at = now() where id = ${a.id}`;
  await audit({ id: a.id, label: label(a), role: a.role }, "password_changed", "user", a.id, "Jelszó / PIN módosítva", {}, ipOf(req));
  return { ok: true };
}

// ---------- igények ----------
const REQ_COLS = sql`id, req_no, user_id, status, task_type, task_type_other, task_code, contact_name, contact_rank, contact_email, org_unit, pickup_place, pickup_at, route, route_points, use_start, use_end, passengers, vehicle_type, vehicle_count, equipment, note, phone, copy_sent, confirm_requested_at, responded_at, responded_via, deleted_at, deleted_by, deleted_reason, created_at, updated_at`;

function validateRequest(b: any) {
  const task_type = clean(b.task_type, 60);
  if (!TASK_TYPES.includes(task_type)) throw new HttpError(400, "Válasszon feladat jellegét.");
  const task_type_other = clean(b.task_type_other, 200);
  if (task_type === "egyéb" && !task_type_other) throw new HttpError(400, "Egyéb feladat esetén adja meg a feladat jellegét.");
  const contact_name = clean(b.contact_name, 120), contact_rank = clean(b.contact_rank, 80), contact_email = clean(b.contact_email, 200).toLowerCase();
  if (!contact_name) throw new HttpError(400, "Adja meg az igénylő nevét.");
  if (!isEmail(contact_email)) throw new HttpError(400, "Érvénytelen e-mail cím.");
  const org_unit = clean(b.org_unit, 200); if (!org_unit) throw new HttpError(400, "Adja meg a szervezeti elemet.");
  const pickup_place = clean(b.pickup_place, 400); if (!pickup_place) throw new HttpError(400, "Adja meg a kiállás helyét.");
  const route = clean(b.route, 1500); if (!route) throw new HttpError(400, "Adja meg a menetvonalat.");
  const d = (v: unknown) => { const t = new Date(String(v)); return isNaN(+t) ? null : t; };
  const pickup_at = d(b.pickup_at), use_start = d(b.use_start), use_end = d(b.use_end);
  if (!pickup_at) throw new HttpError(400, "Adja meg a kiállás idejét.");
  if (!use_start || !use_end) throw new HttpError(400, "Adja meg az igénybevétel kezdetét és végét.");
  if (use_end <= use_start) throw new HttpError(400, "Az igénybevétel vége a kezdete után legyen.");
  const passengers = Math.max(0, Math.min(200, parseInt(b.passengers) || 0));
  const vehicle_type = clean(b.vehicle_type, 40);
  if (!VEHICLES.includes(vehicle_type)) throw new HttpError(400, "Válasszon gépjármű-típust.");
  const vehicle_count = Math.max(1, Math.min(50, parseInt(b.vehicle_count) || 1));
  const equipment = (Array.isArray(b.equipment) ? b.equipment : []).slice(0, 20)
    .map((e: any) => ({ name: clean(e?.name, 100), qty: Math.max(1, Math.min(9999, parseInt(e?.qty) || 1)) })).filter((e: any) => e.name);
  const rp = (Array.isArray(b.route_points) ? b.route_points : []).slice(0, 30)
    .map((p: any) => ({ kind: ["start", "stop", "end"].includes(p?.kind) ? p.kind : "stop", name: clean(p?.name, 200), lat: Number(p?.lat) || 0, lng: Number(p?.lng) || 0 }));
  const phone = clean(b.phone, 40); if (!phone) throw new HttpError(400, "Adja meg a telefonszámot.");
  return { task_type, task_type_other: task_type === "egyéb" ? task_type_other : null, contact_name, contact_rank, contact_email, org_unit, pickup_place, route, route_points: rp, pickup_at, use_start, use_end, passengers, vehicle_type, vehicle_count, equipment, note: clean(b.note, 2000), phone };
}

async function createRequest(a: Actor, body: any, req: Request) {
  const v = validateRequest(body);
  const year = new Date().getFullYear();
  const [r] = await sql`
    insert into hhkcar.requests (req_no, user_id, task_type, task_type_other, contact_name, contact_rank, contact_email, org_unit, pickup_place, pickup_at, route, route_points, use_start, use_end, passengers, vehicle_type, vehicle_count, equipment, note, phone)
    values ('HHK-' || ${year}::text || '-' || lpad(nextval('hhkcar.request_seq')::text, 4, '0'), ${a.id}, ${v.task_type}, ${v.task_type_other}, ${v.contact_name}, ${v.contact_rank}, ${v.contact_email}, ${v.org_unit}, ${v.pickup_place}, ${v.pickup_at}, ${v.route}, ${sql.json(v.route_points as any)}, ${v.use_start}, ${v.use_end}, ${v.passengers}, ${v.vehicle_type}, ${v.vehicle_count}, ${sql.json(v.equipment as any)}, ${v.note}, ${v.phone})
    returning *`;
  await audit({ id: a.id, label: label(a), role: a.role }, "request_created", "request", r.id, `Igény véglegesítve: ${r.req_no} (${r.task_type}, ${fmtDT(r.use_start)})`, { req_no: r.req_no, send_copy: !!body.send_copy }, ipOf(req));
  let copy: any = null;
  if (body.send_copy) {
    const to = isEmail(a.email ?? "") ? a.email! : v.contact_email;
    const html = mailShell("Igénye rögzítésre került", `<p style="font-size:14px;line-height:1.5">Tisztelt ${esc(v.contact_name)}!<br>Az alábbi gépjárműigényt rögzítettük a rendszerben. A diszpécser a feldolgozás után külön levélben kérheti az igény megerősítését.</p>${summaryHtml(r)}`);
    copy = await sendMail("request_copy", to, `HHKcar – igény rögzítve (${r.req_no})`, html, `Igénye rögzítésre került.\n\n${summaryText(r)}`);
    await sql`update hhkcar.requests set copy_sent = ${copy.ok} where id = ${r.id}`;
    await audit({ id: a.id, label: label(a), role: a.role }, copy.ok ? "copy_sent" : "copy_failed", "request", r.id, `Másolat ${copy.ok ? "elküldve" : "küldése sikertelen"}: ${to}`, { status: copy.status }, ipOf(req));
  }
  return { request: outReq(r), copy };
}
function outReq(r: any) { const { confirm_nonce, ...rest } = r; return rest; }

async function listRequests(a: Actor, url: URL) {
  const from = url.searchParams.get("from"), to = url.searchParams.get("to");
  const rows = a.role === "user"
    ? await sql`select ${REQ_COLS} from hhkcar.requests where user_id = ${a.id} order by use_start desc limit 300`
    : await sql`select ${REQ_COLS} from hhkcar.requests where true
        ${from ? sql`and use_start >= ${from}` : sql``} ${to ? sql`and use_start < ${to}` : sql``} order by use_start asc, created_at asc limit 5000`;
  return { requests: rows };
}

async function getRequestRow(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "Az igény nem található.");
  const [r] = await sql`select * from hhkcar.requests where id = ${id}`;
  if (!r) throw new HttpError(404, "Az igény nem található.");
  return r;
}

async function requestConfirmation(a: Actor, id: string, req: Request) {
  const r = await getRequestRow(id);
  if (r.status === "deleted") throw new HttpError(409, "A törölt igényhez nem kérhető megerősítés.");
  if (r.status === "confirmed") throw new HttpError(409, "Az igény már meg van erősítve.");
  const nonce = toHex(crypto.getRandomValues(new Uint8Array(8)));
  await sql`update hhkcar.requests set status = 'confirm_pending', confirm_nonce = ${nonce}, confirm_requested_at = now(), updated_at = now() where id = ${id}`;
  const exp = Math.floor(Date.now() / 1000) + 14 * 86400;
  const t = await signToken({ typ: "resp", rid: id, n: nonce, exp });
  const link = (act: string) => `${APP_URL}/respond.html?t=${encodeURIComponent(t)}&a=${act}`;
  const html = mailShell("Kérjük, erősítse meg gépjárműigényét",
    `<p style="font-size:14px;line-height:1.5">Tisztelt ${esc(r.contact_name)}!<br>Az alábbi gépjárműigénnyel kapcsolatban kérjük visszajelzését. Kérjük, kattintson a megfelelő gombra (a megerősítés a következő oldalon véglegesíthető).</p>${summaryHtml(r)}`,
    `<div style="margin-top:18px">${btn(link("confirm"), "Igény megerősítése", C.olive)}${btn(link("delete"), "Igény törlése", C.red)}</div><p style="font-size:11px;color:#6b6a5f;margin-top:14px">A hivatkozások 14 napig érvényesek.</p>`);
  const m = await sendMail("confirm_request", r.contact_email, `HHKcar – igény megerősítése kérjük (${r.req_no})`, html,
    `Kérjük, erősítse meg gépjárműigényét.\n\n${summaryText(r)}\n\nIgény megerősítése: ${link("confirm")}\nIgény törlése: ${link("delete")}`);
  await audit({ id: a.id, label: label(a), role: a.role }, "confirm_requested", "request", id, `Megerősítés kérve: ${r.req_no} → ${r.contact_email} (${m.status})`, { mail: m.status }, ipOf(req));
  return { ok: m.ok, mail: m, ...(m.ok ? {} : { links: { confirm: link("confirm"), delete: link("delete") } }) };
}

async function deleteRequest(a: Actor, id: string, body: any, req: Request) {
  const r = await getRequestRow(id);
  if (r.status === "deleted") throw new HttpError(409, "Az igény már törölve van.");
  const reason = clean(body?.reason, 500);
  await sql`update hhkcar.requests set status = 'deleted', deleted_at = now(), deleted_by = ${label(a)}, deleted_reason = ${reason || null}, confirm_nonce = null, updated_at = now() where id = ${id}`;
  await audit({ id: a.id, label: label(a), role: a.role }, "request_deleted", "request", id, `Igény törölve: ${r.req_no}${reason ? " – " + reason : ""}`, { reason }, ipOf(req));
  return { ok: true };
}

async function patchRequest(a: Actor, id: string, body: any, req: Request) {
  const r = await getRequestRow(id);
  const code = clean(body.task_code, 80);
  await sql`update hhkcar.requests set task_code = ${code || null}, updated_at = now() where id = ${id}`;
  await audit({ id: a.id, label: label(a), role: a.role }, "request_updated", "request", id, `Feladat kód módosítva: ${r.req_no} → ${code || "(üres)"}`, { task_code: code }, ipOf(req));
  return { ok: true };
}

async function resendCopy(a: Actor, id: string, req: Request) {
  const r = await getRequestRow(id);
  if (a.role === "user" && r.user_id !== a.id) throw new HttpError(403, "Nincs jogosultsága.");
  const to = a.role === "user" && isEmail(a.email ?? "") ? a.email! : r.contact_email;
  const html = mailShell("Igény összesítő", summaryHtml(r));
  const m = await sendMail("request_copy", to, `HHKcar – igény összesítő (${r.req_no})`, html, summaryText(r));
  await audit({ id: a.id, label: label(a), role: a.role }, m.ok ? "copy_sent" : "copy_failed", "request", id, `Másolat ${m.ok ? "elküldve" : "sikertelen"}: ${to}`, { status: m.status }, ipOf(req));
  return { ok: m.ok, mail: m };
}

// ---------- nyilvános válasz (e-mail gombok) ----------
async function respondInfo(t: string) {
  const p = await verifyToken(t);
  if (!p || p.typ !== "resp") throw new HttpError(400, "Érvénytelen vagy lejárt hivatkozás.");
  const [r] = await sql`select ${REQ_COLS}, confirm_nonce from hhkcar.requests where id = ${p.rid}`;
  if (!r) throw new HttpError(404, "Az igény nem található.");
  const valid = r.status === "confirm_pending" && r.confirm_nonce === p.n;
  const { confirm_nonce, ...rest } = r;
  return { request: rest, actionable: valid, status: r.status };
}
async function respond(body: any, req: Request) {
  const p = await verifyToken(String(body.t ?? ""));
  if (!p || p.typ !== "resp") throw new HttpError(400, "Érvénytelen vagy lejárt hivatkozás.");
  const act = body.action === "confirm" ? "confirm" : body.action === "delete" ? "delete" : null;
  if (!act) throw new HttpError(400, "Ismeretlen művelet.");
  const [r] = await sql`select * from hhkcar.requests where id = ${p.rid}`;
  if (!r) throw new HttpError(404, "Az igény nem található.");
  if (r.status !== "confirm_pending" || r.confirm_nonce !== p.n) throw new HttpError(409, "Erre az igényre már érkezett válasz, vagy a hivatkozás már nem érvényes.");
  const who = { label: `${r.contact_name} <${r.contact_email}>`, role: "requester" };
  if (act === "confirm") {
    await sql`update hhkcar.requests set status = 'confirmed', responded_at = now(), responded_via = 'email', confirm_nonce = null, updated_at = now() where id = ${r.id}`;
    await audit(who, "request_confirmed", "request", r.id, `Igény megerősítve az igénylő által: ${r.req_no}`, {}, ipOf(req));
  } else {
    await sql`update hhkcar.requests set status = 'deleted', responded_at = now(), responded_via = 'email', deleted_at = now(), deleted_by = ${who.label}, deleted_reason = 'Az igénylő törölte e-mailes visszajelzéssel', confirm_nonce = null, updated_at = now() where id = ${r.id}`;
    await audit(who, "request_deleted", "request", r.id, `Igény törölve az igénylő által (e-mail): ${r.req_no}`, {}, ipOf(req));
  }
  return { ok: true, status: act === "confirm" ? "confirmed" : "deleted", req_no: r.req_no };
}

// ---------- havi felhívás ----------
async function recipientCount() {
  const [{ count }] = await sql`select count(distinct email)::int as count from hhkcar.users where role = 'user' and active and email is not null and email <> ''`;
  return { count };
}
async function monthlyCall(a: Actor, body: any, req: Request) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(body.month ?? ""));
  if (!m || +m[2] < 1 || +m[2] > 12) throw new HttpError(400, "Érvénytelen hónap.");
  if (body.confirm !== true) throw new HttpError(400, "Megerősítés szükséges.");
  const monthName = `${m[1]}. ${HU_MONTHS[+m[2] - 1]}`;
  const rcpts = await sql`select distinct email from hhkcar.users where role = 'user' and active and email is not null and email <> ''`;
  const subject = `HHKcar – felhívás a ${monthName} havi gépjárműigények rögzítésére`;
  const line = `Kérem, hogy a ${monthName} havi gépjárműigényeket 3 munkanapon belül a HHKcar felületen rögzíteni szíveskedjenek.`;
  const html = mailShell("Felhívás havi gépjárműigények rögzítésére", `<p style="font-size:15px;line-height:1.6">${esc(line)}</p>`, `<div style="margin-top:16px">${btn(APP_URL, "Belépés a HHKcar felületre", C.olive)}</div>`);
  let sent = 0, failed = 0, notConfigured = 0;
  const list = rcpts.map((x) => x.email as string);
  for (let i = 0; i < list.length; i += 5) {
    const res = await Promise.all(list.slice(i, i + 5).map((to) => sendMail("monthly_call", to, subject, html, `${line}\n\n${APP_URL}`)));
    for (const x of res) x.ok ? sent++ : x.status === "not_configured" ? notConfigured++ : failed++;
  }
  await audit({ id: a.id, label: label(a), role: a.role }, "monthly_call", "mail", null, `Havi felhívás kiküldve: ${monthName} – ${sent}/${list.length} címzett`, { month: body.month, recipients: list.length, sent, failed, notConfigured }, ipOf(req));
  return { recipients: list.length, sent, failed, not_configured: notConfigured, month: monthName };
}

// ---------- felhasználók (master) ----------
async function listUsers(a: Actor) {
  const rows = await sql`select id, login_id, role, email, name, rank, org_unit, active, last_login, created_at, created_by, locked_until, pass_changed_at from hhkcar.users
    ${a.role === "master" ? sql`` : sql`where role = 'user'`} order by role, created_at`;
  return { users: rows };
}
async function deleteUser(a: Actor, id: string, req: Request) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "A felhasználó nem található.");
  const [u] = await sql`select id, login_id, role, email, name from hhkcar.users where id = ${id}`;
  if (!u) throw new HttpError(404, "A felhasználó nem található.");
  if (u.role !== "user") throw new HttpError(400, "Master / diszpécser fiók nem törölhető.");
  const [{ n }] = await sql`select count(*)::int as n from hhkcar.requests where user_id = ${id}`;
  await sql.begin(async (tx) => {
    await tx`update hhkcar.requests set user_id = null where user_id = ${id}`;
    await tx`delete from hhkcar.users where id = ${id}`;
  });
  await audit({ id: a.id, label: label(a), role: a.role }, "user_deleted", "user", id, `Felhasználó törölve: ${u.login_id}${n ? ` (${n} igénye megmaradt)` : ""}`, { name: u.name, requests_kept: n }, ipOf(req));
  return { ok: true, requests_kept: n };
}
function credentialMail(u: any, pin: string) {
  const html = mailShell("Hozzáférés a HHKcar gépjárműigénylő felülethez",
    `<p style="font-size:14px;line-height:1.5">Tisztelt ${esc(u.name || "Felhasználó")}!<br>Az Ön hozzáférése létrejött. A belépéshez használja az alábbi adatokat:</p>
     <table role="presentation" cellpadding="0" cellspacing="0" style="margin:10px 0;font-size:15px"><tr><td style="padding:6px 14px 6px 0;color:#6b6a5f">E-mail:</td><td style="font-weight:bold">${esc(u.email)}</td></tr>
     <tr><td style="padding:6px 14px 6px 0;color:#6b6a5f">PIN-kód:</td><td style="font-weight:bold;font-size:22px;letter-spacing:.25em">${esc(pin)}</td></tr></table>
     <p style="font-size:13px;color:#6b6a5f">Belépés után a PIN-kód a felület jobb felső menüjében („Jelszó módosítása”) módosítható.</p>`,
    `<div style="margin-top:12px">${btn(APP_URL, "Belépés a HHKcar felületre", C.olive)}</div>`);
  return { html, text: `Hozzáférése létrejött.\nE-mail: ${u.email}\nPIN-kód: ${pin}\nBelépés: ${APP_URL}\nA PIN-kód belépés után módosítható.` };
}
async function createUser(a: Actor, body: any, req: Request) {
  const email = clean(body.email, 200).toLowerCase();
  if (!isEmail(email)) throw new HttpError(400, "Érvénytelen e-mail cím.");
  const [ex] = await sql`select id from hhkcar.users where login_id = ${email}`;
  if (ex) throw new HttpError(409, "Ez az e-mail cím már regisztrálva van.");
  const pin = pickPin(body.pin);
  const { salt, hash } = await makeHash(pin);
  const [u] = await sql`insert into hhkcar.users (login_id, role, email, name, rank, org_unit, phone, pass_hash, pass_salt, pass_iter, created_by)
    values (${email}, 'user', ${email}, ${clean(body.name, 120)}, ${clean(body.rank, 80)}, ${clean(body.org_unit, 200)}, ${clean(body.phone, 40)}, ${hash}, ${salt}, ${PBKDF2_ITER}, ${label(a)}) returning id, login_id, email, name, rank, org_unit`;
  await audit({ id: a.id, label: label(a), role: a.role }, "user_created", "user", u.id, `Felhasználó regisztrálva: ${email}`, { name: u.name }, ipOf(req));
  let mail = null;
  if (body.send) mail = await sendCredentials(a, u, pin, req);
  return { user: u, pin, mail };
}
async function sendCredentials(a: Actor, u: any, pin: string, req: Request) {
  const c = credentialMail(u, pin);
  const m = await sendMail("credentials", u.email, "HHKcar – belépési adatok", c.html, c.text);
  await audit({ id: a.id, label: label(a), role: a.role }, m.ok ? "credentials_sent" : "credentials_failed", "user", u.id, `Belépési adatok ${m.ok ? "kiküldve" : "kiküldése sikertelen"}: ${u.email}`, { status: m.status }, ipOf(req));
  return m;
}
async function resetPin(a: Actor, id: string, body: any, req: Request) {
  const [u] = await sql`select id, login_id, role, email, name from hhkcar.users where id = ${id}`;
  if (!u) throw new HttpError(404, "A felhasználó nem található.");
  if (u.role !== "user") throw new HttpError(400, "Master / diszpécser jelszavát a fiók tulajdonosa módosíthatja.");
  const pin = pickPin(body?.pin);
  const { salt, hash } = await makeHash(pin);
  await sql`update hhkcar.users set pass_hash = ${hash}, pass_salt = ${salt}, pass_iter = ${PBKDF2_ITER}, failed_attempts = 0, locked_until = null, pass_changed_at = now() where id = ${id}`;
  await audit({ id: a.id, label: label(a), role: a.role }, "pin_reset", "user", id, `Új PIN generálva: ${u.email}`, {}, ipOf(req));
  let mail = null;
  if (body?.send) mail = await sendCredentials(a, u, pin, req);
  return { pin, mail };
}
async function patchUser(a: Actor, id: string, body: any, req: Request) {
  const [u] = await sql`select id, login_id, role from hhkcar.users where id = ${id}`;
  if (!u) throw new HttpError(404, "A felhasználó nem található.");
  if (u.role === "master" && body.active === false) throw new HttpError(400, "A master fiók nem tiltható le.");
  if (typeof body.active === "boolean") {
    await sql`update hhkcar.users set active = ${body.active} where id = ${id}`;
    await audit({ id: a.id, label: label(a), role: a.role }, body.active ? "user_activated" : "user_deactivated", "user", id, `Fiók ${body.active ? "engedélyezve" : "letiltva"}: ${u.login_id}`, {}, ipOf(req));
  }
  if (typeof body.name === "string" || typeof body.rank === "string" || typeof body.org_unit === "string") {
    await sql`update hhkcar.users set name = coalesce(${typeof body.name === "string" ? clean(body.name, 120) : null}, name), rank = coalesce(${typeof body.rank === "string" ? clean(body.rank, 80) : null}, rank), org_unit = coalesce(${typeof body.org_unit === "string" ? clean(body.org_unit, 200) : null}, org_unit) where id = ${id}`;
    await audit({ id: a.id, label: label(a), role: a.role }, "user_updated", "user", id, `Felhasználói adatok módosítva: ${u.login_id}`, {}, ipOf(req));
  }
  return { ok: true };
}

// ---------- napló, analitika ----------
async function listAudit(url: URL) {
  const lim = Math.min(500, Math.max(10, parseInt(url.searchParams.get("limit") ?? "200") || 200));
  const before = url.searchParams.get("before");
  const q = clean(url.searchParams.get("q") ?? "", 100);
  const action = clean(url.searchParams.get("action") ?? "", 60);
  const from = url.searchParams.get("from"), to = url.searchParams.get("to");
  const rows = await sql`select id, ts, actor, role, action, target_type, target_id, summary, details, ip from hhkcar.audit_log where true
    ${before ? sql`and id < ${before}` : sql``}
    ${q ? sql`and (summary ilike ${"%" + q + "%"} or actor ilike ${"%" + q + "%"})` : sql``}
    ${action ? sql`and action = ${action}` : sql``}
    ${from ? sql`and ts >= ${from}` : sql``} ${to ? sql`and ts < ${to}` : sql``}
    order by id desc limit ${lim}`;
  const [{ count }] = await sql`select count(*)::int as count from hhkcar.audit_log`;
  return { entries: rows, total: count };
}
async function analytics() {
  const rows = await sql`select r.id, r.req_no, r.status, r.task_type, r.org_unit, r.vehicle_type, r.vehicle_count, r.passengers, r.use_start, r.use_end, r.pickup_at, r.created_at, r.confirm_requested_at, r.responded_at, r.contact_name, r.contact_email, r.equipment, r.copy_sent, r.deleted_by
    from hhkcar.requests r order by r.use_start`;
  const [m] = await sql`select count(*) filter (where status = 'sent')::int as sent, count(*) filter (where status <> 'sent')::int as failed from hhkcar.mail_log`;
  const [u] = await sql`select count(*) filter (where role = 'user')::int as users, count(*) filter (where role = 'user' and active)::int as active_users from hhkcar.users`;
  return { requests: rows, mail: m, users: u };
}
const EXPORT_ACTIONS = new Set(["export_xlsx", "export_pdf"]);

// ---------- útvonalválasztó ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/(functions\/v1\/)?hhkcar-api/, "").replace(/\/+$/, "") || "/";
    const seg = path.split("/").filter(Boolean);
    const body = req.method === "POST" || req.method === "PATCH" ? await req.json().catch(() => ({})) : {};
    const m = req.method;

    if (path === "/health") return json({ ok: true, version: VERSION, mail: !!MAIL_WEBHOOK_URL, app_url: APP_URL });
    if (m === "POST" && path === "/auth/login") return json(await login(body, req));
    if (m === "GET" && path === "/public/respond-info") return json(await respondInfo(url.searchParams.get("t") ?? ""));
    if (m === "POST" && path === "/public/respond") return json(await respond(body, req));

    const a = await authenticate(req);
    if (m === "GET" && path === "/auth/me") return json({ user: pubUser(a), mail_configured: !!MAIL_WEBHOOK_URL });
    if (m === "POST" && path === "/auth/change-password") return json(await changePassword(a, body, req));

    if (seg[0] === "requests") {
      if (m === "GET" && seg.length === 1) return json(await listRequests(a, url));
      if (m === "POST" && seg.length === 1) return json(await createRequest(a, body, req), 201);
      if (seg.length >= 2) {
        const id = seg[1];
        if (m === "GET" && seg.length === 2) {
          const r = await getRequestRow(id);
          if (a.role === "user" && r.user_id !== a.id) throw new HttpError(403, "Nincs jogosultsága.");
          return json({ request: outReq(r) });
        }
        if (m === "POST" && seg[2] === "copy") return json(await resendCopy(a, id, req));
        needStaff(a);
        if (m === "PATCH" && seg.length === 2) return json(await patchRequest(a, id, body, req));
        if (m === "POST" && seg[2] === "request-confirmation") return json(await requestConfirmation(a, id, req));
        if (m === "POST" && seg[2] === "delete") return json(await deleteRequest(a, id, body, req));
      }
    }
    if (m === "GET" && path === "/calls/recipients") { needStaff(a); return json(await recipientCount()); }
    if (m === "POST" && path === "/calls/monthly") { needStaff(a); return json(await monthlyCall(a, body, req)); }
    if (m === "POST" && path === "/audit/event") {
      needStaff(a);
      if (!EXPORT_ACTIONS.has(body.action)) throw new HttpError(400, "Ismeretlen esemény.");
      await audit({ id: a.id, label: label(a), role: a.role }, body.action, "export", null, clean(body.summary, 300) || "Export", { rows: Number(body.rows) || 0, period: clean(body.period, 40) }, ipOf(req));
      return json({ ok: true });
    }
    if (seg[0] === "users" && seg.length === 3 && seg[2] === "delete" && m === "POST") { needStaff(a); return json(await deleteUser(a, seg[1], req)); }
    if (seg[0] === "users" && seg.length === 1 && m === "GET") { needStaff(a); return json(await listUsers(a)); }
    if (seg[0] === "users") {
      needMaster(a);
      if (m === "POST" && seg.length === 1) return json(await createUser(a, body, req), 201);
      if (m === "PATCH" && seg.length === 2) return json(await patchUser(a, seg[1], body, req));
      if (m === "POST" && seg[2] === "reset-pin") return json(await resetPin(a, seg[1], body, req));
    }
    if (m === "GET" && path === "/audit") { needMaster(a); return json(await listAudit(url)); }
    if (m === "GET" && path === "/analytics") { needMaster(a); return json(await analytics()); }
    throw new HttpError(404, "Ismeretlen végpont.");
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error("API error", e);
    return json({ error: "Szerverhiba történt. Kérjük, próbálja újra." }, 500);
  }
});
