"use strict";
const APP = "Raj Faded Studio";
// language: Marathi unless this device chose English. Changing it reloads the page.
const LANG = /(?:^|; )lang=en/.test(document.cookie) ? "en" : "mr";
const L = (mr, en) => LANG === "en" ? en : mr;
const langBtn = () => `<button type="button" class="ghost mini langbtn" data-act="lang" lang="${L("en", "mr")}">${L("English", "मराठी")}</button>`;
document.documentElement.lang = LANG;
const $ = (s, e = document) => e.querySelector(s);
const $$ = (s, e = document) => [...e.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const ini = n => esc(Array.from(n || "?")[0]);
const rs = n => "₹" + Number(n || 0).toLocaleString("en-IN");
const mins = n => { n = +n || 0; const h = Math.floor(n / 60), m = n % 60; return (h ? h + L(" तास", " hr") : "") + (h && m ? " " : "") + (m || !h ? m + L(" मिनिटे", " min") : ""); };
const PAL = ["#7C6BFF", "#22D3EE", "#34D399", "#FBBF24", "#FB5C86", "#38BDF8"];
const GR = [["#7C6BFF", "#22D3EE"], ["#10B981", "#22D3EE"], ["#FBBF24", "#FB5C86"], ["#FB5C86", "#8B5CF6"], ["#38BDF8", "#6366F1"], ["#F472B6", "#FB923C"]];
const hash = x => [...String(x || "")].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const avs = n => { const [a, b] = GR[hash(n) % GR.length]; return `--a:${a};--b:${b}`; };
const NOUN = { "/admin/barbers": L("न्हावी", "barber") };
const SKEL = '<div class="card skel"></div><div class="card skel"></div>';
const EMPTY = t => `<p class="empty">${t}</p>`;
const svg = d => `<svg viewBox="0 0 24 24">${d}</svg>`;
const ico = {
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  today: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  users: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17 14.3c2.6.1 4.2 1.6 4.7 4.2"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  home: svg('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>'),
  history: svg('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 7v5l3 2"/>'),
  tag: svg('<path d="M20 13l-7 7-9-9V4h7z"/><circle cx="8" cy="8" r="1.4"/>'),
  wallet: svg('<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h14V9H5a2 2 0 0 1-2-2z"/><circle cx="16" cy="14.5" r="1.2"/>'),
  eye: svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeoff: svg('<path d="M3 3l18 18"/><path d="M10.6 6.1A10.6 10.6 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.9"/><path d="M6.6 6.7C3.9 8.5 2 12 2 12s3.6 6 10 6c1.6 0 3-.4 4.2-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  qr: svg('<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M14 14h3v3h-3zM20 14v6h-6"/>'),
  lunch: svg('<path d="M5 8h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V8z"/><path d="M16 9h2a2 2 0 0 1 0 4h-2"/><path d="M8 3v2M12 3v2"/>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>'),
  bell: svg('<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
};
let barberQR = null, shops = [];
let me = null, timer = null, reload = async () => {}, people = [], bk = null, rsch = null, svcs = [], byId = {};
let method = "cash", hrange = "today", nSeen = -1, nTimer = null, nData = { unread: 0, items: [] };

const per = h => LANG === "en" ? (h < 12 ? "AM" : "PM") : h < 12 ? L("सकाळी", "AM") : h < 16 ? L("दुपारी", "PM") : h < 20 ? L("सायंकाळी", "PM") : L("रात्री", "PM");
const tparts = t => { const [h, m] = t.split(":").map(Number); return [per(h), `${h % 12 || 12}:${String(m).padStart(2, "0")}`]; };
const fmtT = t => (LANG === "en" ? tparts(t).reverse() : tparts(t)).join(" ");
const fmtD = iso => new Date(iso + "T00:00:00").toLocaleDateString(L("mr-IN", "en-IN"), { weekday: "short", day: "numeric", month: "short" });
const dayLbl = (x, i) => i === 0 ? L("आज", "Today") : i === 1 ? L("उद्या", "Tomorrow") : fmtD(x);

const cache = new Map();  // last answer for each screen, shown at once while the fresh one loads
let peek = false;
function offline(on) {
  let el = $("#offline");
  if (!on) return el?.remove();
  if (el) return;
  el = document.createElement("div"); el.id = "offline"; el.setAttribute("role", "status");
  el.textContent = L("इंटरनेट कमजोर आहे, पुन्हा प्रयत्न करत आहोत…", "Weak connection, retrying…");
  document.body.append(el);
}
async function api(p, m = "GET", b, wait) {
  if (peek && m === "GET") { if (cache.has(p)) return structuredClone(cache.get(p)); throw new Error("not cached"); }
  const done = working(m !== "GET"), stop = new AbortController(), t = setTimeout(() => stop.abort(), wait || (m === "GET" ? 12000 : 30000));
  let r, d;
  try {
    r = await fetch("/api" + p, { method: m, signal: stop.signal, headers: b ? { "Content-Type": "application/json" } : {}, body: b ? JSON.stringify(b) : undefined });
    d = await r.json().catch(e => { if (stop.signal.aborted) throw e; return null; });
  } catch {
    offline(true);
    throw new Error(m === "GET" ? L("इंटरनेट कनेक्शन तपासा", "Check your internet connection") : L("उत्तर आले नाही. काम झाले का ते तपासून मगच पुन्हा करा", "No reply. Check whether it was saved before trying again"));
  } finally { clearTimeout(t); done(); }
  offline(false);
  if (r.status === 401 && me) { me = null; cache.clear(); stopNotif(); go("/login", true); }
  if (!r.ok) throw Object.assign(new Error(typeof d?.detail === "string" ? d.detail : L("काहीतरी चुकले, पुन्हा प्रयत्न करा", "Something went wrong, please try again")), { status: r.status });
  if (m === "GET") cache.set(p, structuredClone(d));
  return d;
}
function toast(m, bad) { const t = document.createElement("div"); t.className = "toast" + (bad ? " bad" : ""); t.textContent = (bad ? "" : "✓ ") + m; document.body.append(t); setTimeout(() => t.classList.add("bye"), 3100); setTimeout(() => t.remove(), 3400); }
const run = async f => { try { await f(); } catch (e) { toast(e.message, true); } };
const refresh = () => reload().catch(() => {});
// entrance animation when a list first appears; after that only the items that changed move
function put(el, html) {
  if (!el) return;
  const fresh = el.dataset.p !== "1"; el.dataset.p = html.trim() ? "1" : "0";
  el.classList.toggle("fresh", fresh);
  if (fresh) el.innerHTML = html; else patch(el, html, true);
}
function count(b, n, pre = "", from = 0) {  // the number runs from the old value to the new one
  const f = v => pre + v.toLocaleString("en-IN");
  b.dataset.n = n;
  if (n === from || reduced) { b.textContent = f(n); return; }
  const t0 = performance.now(), step = t => { if (+b.dataset.n !== n) return; const k = Math.max(0, Math.min(1, (t - t0) / 700)); b.textContent = f(Math.round(from + (n - from) * (1 - Math.pow(1 - k, 3)))); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function stats(items) {
  const el = $("#stats"); if (!el) return;
  if ($$("b", el).length !== items.length) el.innerHTML = items.map(([, , pre = "", c = "violet"]) => `<div class="stat c-${c}"><b data-n="0">${pre}0</b><span></span></div>`).join("");
  $$("b", el).forEach((b, i) => {
    const [n, label, pre = ""] = items[i];
    b.nextElementSibling.textContent = label;
    if (+b.dataset.n !== +n) count(b, +n, pre, +b.dataset.n); else if (!+n) b.textContent = pre + "0";
  });
}
const leave = async b => { const c = b?.closest(".card"); if (c) { c.classList.add("out"); await new Promise(r => setTimeout(r, 260)); } };
function poll(fn) {
  clearInterval(timer);
  let running = null, again = false;  // one load at a time, so an older answer can never overwrite a newer one
  const load = () => {
    if (running) { again = true; return running; }
    return (running = (async () => { do { again = false; await fn(); } while (again); })().finally(() => { running = null; }));
  };
  let last = Date.now();
  reload = () => { last = Date.now(); return load(); };
  peek = true;  // first paint from what this screen showed last time, then the fresh data
  fn().catch(() => {}).finally(() => { peek = false; load().catch(e => toast(e.message, true)); });
  timer = setInterval(() => { if (!document.hidden && !(isLive() && Date.now() - last < 15000)) reload().catch(() => {}); }, 5000);
}

/* ---------- routing: real URLs (/login, /barber/history, ...) ---------- */
const HOME = { admin: "/admin", barber: "/barber", customer: "/customer" };
function go(path, replace) {
  const tabs = [...BNAV, ...CNAV].map(x => x[0]), a = tabs.indexOf(location.pathname), b = tabs.indexOf(path);
  transition(a >= 0 && b >= 0 && b < a ? "back" : "forward", () => { history[replace ? "replaceState" : "pushState"](null, "", path); route(); window.scrollTo(0, 0); });
}
function route() {
  clearInterval(timer); $$("dialog").forEach(d => d.close());
  const p = location.pathname.replace(/\/+$/, "") || "/";
  const join = p.match(/^\/join\/([A-Za-z0-9]{6,16})$/)?.[1];
  if (join) store.set(join);
  if (!me) {
    if (join) return authView("register", "customer", join);
    if (p === "/register/barber") return authView("register", "barber");
    if (p === "/register" || p === "/register/customer") return authView("register", "customer");
    if (p === "/") return homeView();
    if (p !== "/login") history.replaceState(null, "", "/login");
    return authView("login");
  }
  if (me.role !== "admin" && !nTimer) startNotif();
  const pending = store.get();
  if (pending) {  // scanned a barber's QR while already having an account
    store.set("");
    if (me.role === "customer") run(async () => { const r = await api("/join/" + pending, "POST", {}); toast(r.barber + L(" तुमच्या न्हाव्यांमध्ये जोडले", " added to your barbers")); refresh(); });
  }
  const V = {
    admin: { "/admin": adminView, "/admin/site": siteView },
    barber: { "/barber": () => barberView("today"), "/barber/customers": () => barberView("cust"), "/barber/services": servicesView, "/barber/udhari": udhariView, "/barber/history": historyView },
    customer: { "/customer": customerView, "/customer/history": custHistoryView },
  }[me.role];
  (V[p] || (() => go(HOME[me.role], true)))();
}
window.addEventListener("popstate", () => { delete $("#app").dataset.vt; route(); });
const nav = items => `<nav class="nav">${items.map(([h, i, l, c]) => `<a data-link href="${h}" style="--c:${c}" class="${(location.pathname.replace(/\/+$/, "") || "/") === h ? "on" : ""}"><span class="ic">${i}</span><span>${l}</span></a>`).join("")}</nav>`;
const BNAV = [["/barber", ico.today, L("आज", "Today"), "#10B981"], ["/barber/customers", ico.users, L("ग्राहक", "Customers"), "#38BDF8"], ["/barber/services", ico.tag, L("सेवा", "Services"), "#F59E0B"], ["/barber/udhari", ico.wallet, L("उधार", "Credit"), "#FB5C86"], ["/barber/history", ico.history, L("इतिहास", "History"), "#8B7BFF"]];
const CNAV = [["/customer", ico.home, L("होम", "Home"), "#F59E0B"], ["/customer/history", ico.history, L("इतिहास", "History"), "#8B7BFF"]];

function layout(hero, body, navHtml = "") {
  document.body.dataset.role = me.role;
  $("#app").className = navHtml ? "hasnav" : "";
  $("#app").innerHTML = `<header class="hdr"><div class="pole"></div><div class="bar wrap"><div class="brand"><img class="emb" src="/static/emblem.webp" alt=""><span>RAJ FADED STUDIO</span></div><div class="hr">${langBtn()}<button class="ghost mini" data-act="install" id="inst" hidden>${L("ॲप इंस्टॉल करा", "Install app")}</button>${me.role !== "admin" ? `<button class="bell" data-act="bell" aria-label="${L("सूचना", "Notifications")}">${ico.bell}<b id="badge" hidden>0</b></button>` : ""}<button class="link" data-act="logout">${L("बाहेर पडा", "Log out")}</button></div></div></header><section class="hero2"><div class="wrap">${hero}</div></section><main class="wrap">${body}</main>${navHtml}`;
  paintBell(); paintInstall();
}
function modal(html, id) { const d = document.createElement("dialog"); if (id) d.id = id; d.innerHTML = html; document.body.append(d); d.addEventListener("close", () => { d.removeAttribute("id"); setTimeout(() => d.remove(), reduced ? 0 : 260); }); d.showModal(); return d; }
async function sheet(load, id) {  // open at once with a placeholder, fill when the data arrives
  const d = modal(`${SKEL}<div class="row"><button class="ghost" data-act="close">${L("बंद करा", "Close")}</button></div>`, id);
  try { return [d, await load()]; } catch (e) { d.close(); throw e; }
}
function ask(title, fields, ok, fn) {
  const d = modal(`<form><h3>${title}</h3>${fields.map(f => `<label>${f.label}<input name="${f.name}" value="${esc(f.value)}" ${f.attrs}></label>`).join("")}<p class="err"></p><div class="row"><button type="button" class="ghost" data-act="close">${L("रद्द करा", "Cancel")}</button><button class="primary">${ok}</button></div></form>`);
  $("form", d).onsubmit = async e => { e.preventDefault(); try { await fn(Object.fromEntries(new FormData(e.target))); d.close(); } catch (x) { $(".err", d).textContent = x.message; } };
}
const F = {
  name: v => ({ name: "name", label: L("नाव", "Name"), value: v, attrs: "required minlength=2 maxlength=80" }),
  user: v => ({ name: "username", label: L("वापरकर्ता नाव (लॉगिनसाठी)", "Username (for login)"), value: v, attrs: 'required pattern="[a-zA-Z0-9_.]{3,30}" autocapitalize="none"' }),
  mobile: v => ({ name: "mobile", label: L("मोबाईल नंबर", "Mobile number"), value: v, attrs: 'required type="tel" inputmode="numeric" maxlength="10" pattern="[6-9][0-9]{9}"' }),
  sname: v => ({ name: "name", label: L("सेवेचे नाव (मराठीत)", "Service name (Marathi)"), value: v, attrs: 'required minlength=2 maxlength=40 lang="mr"' }),
  sen: v => ({ name: "name_en", label: L("सेवेचे नाव (इंग्रजीत)", "Service name (English)"), value: v, attrs: 'required minlength=2 maxlength=40 lang="en"' }),
  price: v => ({ name: "price", label: L("किंमत (₹)", "Price (₹)"), value: v, attrs: "required type=number inputmode=numeric min=1 max=100000" }),
  dur: v => ({ name: "duration_min", label: L("लागणारा वेळ (मिनिटे)", "Time needed (minutes)"), value: v, attrs: "required type=number inputmode=numeric min=5 max=480 step=5" }),
};
const mseg = () => `<button type="button" class="${method === "cash" ? "on" : ""}" data-act="method" data-m="cash">${L("रोख", "Cash")}</button><button type="button" class="${method === "upi" ? "on" : ""}" data-act="method" data-m="upi">UPI</button>`;
const dateChips = (dates, sel, act) => `<div class="dates">${dates.map((x, i) => `<button type="button" class="${x === sel ? "on" : ""}" data-act="${act}" data-date="${x}">${dayLbl(x, i)}</button>`).join("")}</div>`;
const slotGrid = (slots, sel, act, day) => `<div class="slots" data-k="${day}">${slots.map((s, i) => { const [p, t] = tparts(s.time); return `<button type="button" style="--i:${i}" class="${s.time === sel ? "pick" : ""}" ${s.free ? "" : "disabled"} data-act="${act}" data-time="${s.time}"><small>${s.lunch ? L("जेवण", "Lunch") : p}</small><b>${t}</b></button>`; }).join("")}</div>`;
const slotsOrNote = (slots, sel, act, note, day) => note ? `<p class="empty">${esc(note)}</p>` : slots.length ? slotGrid(slots, sel, act, day) : `<p class="empty">${L("या दिवशी वेळ शिल्लक नाही.", "No times left on this day.")}</p>`;
const statusChip = a => a.status === "expired" ? `<span class="chip off">${L("कालबाह्य", "Expired")}</span>` : a.status === "cancelled" ? `<span class="chip off">${L("रद्द", "Cancelled")}</span>` : a.pay_pending ? `<span class="chip warn">${L("पेमेंट नोंद बाकी", "Payment not recorded")}</span>` : a.due === 0 ? `<span class="chip ok">${L("पूर्ण भरले", "Paid in full")}</span>` : `<span class="chip warn">${a.paid ? L("अंशतः · ", "Part paid · ") : L("उधार · ", "Credit · ")}${L("बाकी", "due")} ${rs(a.due)}</span>`;

/* ---------- install as an app (PWA) ---------- */
let deferredInstall = null;
const standalone = () => matchMedia("(display-mode:standalone)").matches || navigator.standalone;
function paintInstall() {
  const can = !!deferredInstall && !standalone();
  $$("#inst,#inst2").forEach(b => { b.hidden = !can; });
  const h = $("#ioshint"); if (h) h.hidden = !(/iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone());
}
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferredInstall = e; paintInstall(); });
window.addEventListener("appinstalled", () => { deferredInstall = null; paintInstall(); toast(L("ॲप इंस्टॉल झाले", "App installed")); });

/* ---------- notifications (customer) ---------- */
let rung = 0;
function paintBell() {
  const b = $("#badge"); if (!b) return;
  b.textContent = nData.unread; b.hidden = !nData.unread;
  if (nData.unread > rung) flash(b.parentElement, "ring", 900);
  rung = nData.unread;
}
let pushOn = false, live = null, liveWait = null;
function sysNotify(n) {  // only for devices without push; push already shows it, even when the app is closed
  if (pushOn || !("Notification" in window) || Notification.permission !== "granted") return;
  navigator.serviceWorker?.ready.then(r => r.showNotification(n.title, { body: n.body, icon: "/static/icon-192.png", tag: "n" + n.id })).catch(() => {});
}
async function enablePush() {  // register this phone for push (permission must already be granted)
  if (!("Notification" in window) || !("PushManager" in window) || Notification.permission !== "granted") return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    const { key } = await api("/push/key");
    const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
    await api("/push/subscribe", "POST", sub.toJSON());
    return (pushOn = true);
  } catch { return (pushOn = false); }
}
async function disablePush() {  // on logout: the next person on this phone must not get these messages
  try {
    const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
    if (sub) { await api("/push/unsubscribe", "POST", { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
  } catch {}
  pushOn = false;
}
function pushBanner() {
  const el = $("#pushbar"); if (!el) return;
  const can = "Notification" in window && "PushManager" in window;
  const ios = /iphone|ipad/i.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches;
  el.innerHTML = can && Notification.permission === "default"
    ? `<article class="card pushcard"><b>${me.role === "barber" ? L("ग्राहकाने भेट रद्द केल्यास किंवा वेळ बदलल्यास लगेच फोनवर कळवा", "Get a phone alert the moment a customer cancels or changes a time") : L("तुमचा नंबर जवळ आल्यावर फोनवर सूचना मिळवा", "Get a phone alert when your turn is near")}</b><button class="gold" data-act="perm">${L("सूचना चालू करा", "Turn on notifications")}</button></article>`
    : can && Notification.permission === "denied" ? `<p class="hint">${L("सूचना बंद आहेत. ब्राउझरच्या साइट सेटिंगमधून त्या चालू करा.", "Notifications are blocked. Allow them in your browser's site settings.")}</p>`
    : !can && ios ? `<p class="hint">${L("iPhone वर सूचना मिळण्यासाठी आधी हे ॲप होम स्क्रीनवर जोडा (शेअर → Add to Home Screen).", "On iPhone, first add this app to the home screen to get alerts (Share → Add to Home Screen).")}</p>` : "";
}
// live updates: the server says "something changed" and the open page reloads its data at once
const isLive = () => live?.readyState === 1;
function startLive() {
  if (live || !("EventSource" in window)) return;
  live = new EventSource("/api/events");
  live.onmessage = () => { clearTimeout(liveWait); liveWait = setTimeout(() => { if (!document.hidden) { reload?.().catch(() => {}); pollNotif(); } }, 250); };
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { live?.close(); live = null; }
  else if (me) { if (me.role !== "admin") startLive(); refresh(); pollNotif(); }
});
addEventListener("online", () => { offline(false); refresh(); });
addEventListener("offline", () => offline(true));
async function pollNotif() {
  if (!me || me.role === "admin") return;
  try {
    const d = await api("/notifications");
    if (nSeen >= 0) d.items.filter(i => i.id > nSeen && !i.read).reverse().forEach(n => { toast(n.title, n.kind === "cancel"); sysNotify(n); });
    nSeen = Math.max(nSeen, 0, ...d.items.map(i => i.id)); nData = d; paintBell();
  } catch {}
}
function startNotif() { nSeen = -1; pollNotif(); let at = Date.now(); nTimer = setInterval(() => { if (document.hidden || (isLive() && Date.now() - at < 15000)) return; at = Date.now(); pollNotif(); }, 5000); enablePush(); startLive(); }
function stopNotif() { live?.close(); live = null; clearInterval(nTimer); nTimer = null; nData = { unread: 0, items: [] }; rung = 0; }
function notesHtml() {
  const perm = "Notification" in window && Notification.permission === "default";
  return `<h3>${L("सूचना", "Notifications")}</h3>${nData.items.length ? `<div class="row nrow"><button class="ghost mini" data-act="nReadAll" ${nData.unread ? "" : "disabled"}>${L("सर्व वाचले म्हणून नोंदवा", "Mark all as read")}</button><button class="ghost mini danger" data-act="nClear">${L("सर्व साफ करा", "Clear all")}</button></div>` : ""}
  ${nData.items.map(n => `<div data-k="n${n.id}" class="note ${n.kind} ${n.read ? "" : "new"}"><b>${esc(n.title)}</b><p>${esc(n.body)}</p><small>${esc(n.when)}</small><div class="nacts">${n.read ? "" : `<button class="link" data-act="nRead" data-id="${n.id}">${L("वाचले म्हणून नोंदवा", "Mark as read")}</button>`}<button class="link" data-act="nDel" data-id="${n.id}">${L("हटवा", "Delete")}</button></div></div>`).join("") || EMPTY(L("अजून कोणतीही सूचना नाही.", "No notifications yet."))}
  ${perm ? `<button class="ghost wide" data-act="perm" style="margin-top:10px">${L("फोनवर सूचना चालू करा", "Turn on phone notifications")}</button>` : ""}<div class="row"><button class="ghost" data-act="close">${L("बंद करा", "Close")}</button></div>`;
}
const bellDialog = () => modal(notesHtml(), "nd");
async function nRefresh() { await pollNotif(); const d = $("#nd"); if (d) patch(d, notesHtml(), true); }

/* ---------- public homepage ---------- */
// used only if the server cannot be reached; the admin edits the real values at /admin/site
const SITE = { address_mr: "नगर संभाजीनगर हायवे,\nअशा भेळ शेजारी, नेवासा फाटा", address_en: "Nagar–Sambhajinagar Highway,\nnext to Asha Bhel, Newasa Phata", map_url: "", phones: ["9657569152", "9730734614"], services: [] };
const digits = n => LANG === "en" ? n : n.replace(/\d/g, d => "०१२३४५६७८९"[d]);
const phoneIco = svg('<path d="M5 4h4l2 5-2.5 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>');
const pinIco = svg('<path d="M12 21s-7-5.800-7-11.500a7 7 0 0 1 14 0C19 15.200 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>');
async function homeView() {
  clearInterval(timer); delete document.body.dataset.role;
  let site = SITE;
  try { site = await api("/site"); try { localStorage.setItem("site", JSON.stringify(site)); } catch {} }
  catch { try { site = JSON.parse(localStorage.getItem("site")) || SITE; } catch {} }
  if (me || (location.pathname.replace(/\/+$/, "") || "/") !== "/") return;  // the visitor moved on meanwhile
  const map = site.map_url || "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(site.address_mr.replace(/\n/g, " "));
  const first = site.phones[0];
  $("#app").className = "home";
  $("#app").innerHTML = `<div class="pole"></div>
  <header class="htop"><div class="hwrap"><a data-link href="/" class="brand"><img class="emb" src="/static/emblem.webp" alt=""><span>RAJ FADED STUDIO</span></a><div class="hr">${langBtn()}<a data-link href="/login" class="ghost">${L("लॉगिन", "Log in")}</a></div></div></header>
  <main>
   <section class="hhero hwrap">
    <div class="mirror"><img src="/static/logo-gold.webp" alt="${APP}" width="640" height="516"></div>
    <div class="hcopy"><h1>${L("हेअरकट साठी बुकिंग करा", "Book your haircut")}<br>${L("तेही घरबसल्या&nbsp;!!", "from home&nbsp;!!")}</h1><p>${L("न्हावी निवडा, सेवा निवडा आणि सोयीची वेळ आरक्षित करा. तुमचा क्रमांक फोनवरच पाहा.", "Choose your barber and services, and reserve a time that suits you. See your queue number on your phone.")}</p>
     <div class="hcta"><a data-link href="/login" class="gold">${L("वेळ आरक्षित करा", "Reserve a time")}</a><a class="ghost" href="tel:+91${first}">${phoneIco} ${L("कॉल करा", "Call us")}</a></div></div>
   </section>
   ${site.services.length ? `<section class="hwrap hsec"><h2>${L("आमच्या सेवा", "Our services")}</h2><ul class="board">${site.services.map(x => `<li>${esc(L(x.mr, x.en))}</li>`).join("")}</ul><p class="hnote">${L("प्रत्येक सेवेचा दर आणि लागणारा वेळ लॉगिन केल्यावर दिसतो.", "Log in to see the price and time of each service.")}</p></section>` : ""}
   <section class="hwrap hsec"><h2>${L("पहिल्यांदा येताय?", "First visit?")}</h2><ol class="steps"><li><b>${L("QR स्कॅन करा", "Scan the QR")}</b><span>${L("सलूनमध्ये लावलेला तुमच्या न्हाव्याचा QR फोनच्या कॅमेऱ्याने स्कॅन करा.", "Scan your barber's QR in the salon with your phone camera.")}</span></li><li><b>${L("नोंदणी करा", "Register")}</b><span>${L("नाव, मोबाईल नंबर आणि पासवर्ड टाका.", "Enter your name, mobile number and password.")}</span></li><li><b>${L("वेळ ठरवा", "Pick a time")}</b><span>${L("रांगेत सामील व्हा किंवा पुढची वेळ आरक्षित करा.", "Join the queue or reserve a later time.")}</span></li></ol></section>
   <section class="hwrap hsec visit" id="visit"><h2>${L("आम्हाला भेट द्या", "Visit us")}</h2>
    <div class="vgrid"><div class="vcard"><h3>${pinIco} ${L("पत्ता", "Address")}</h3><address>${esc(L(site.address_mr, site.address_en))}</address><a class="ghost" href="${esc(map)}" target="_blank" rel="noopener">${L("नकाशावर पाहा", "View on map")}</a></div>
    <div class="vcard"><h3>${phoneIco} ${L("संपर्क", "Contact")}</h3>${site.phones.map(n => `<a class="num" href="tel:+91${esc(n)}">${digits(esc(n))}</a>`).join("")}<p class="hnote">${L("कॉल करण्यासाठी नंबरवर दाबा.", "Tap a number to call.")}</p></div></div>
   </section>
  </main>
  <footer class="hfoot hwrap"><p>${APP}</p><button class="ghost" data-act="install" id="inst2" hidden>${L("ॲप इंस्टॉल करा", "Install app")}</button><p class="hnote" id="ioshint" hidden>${L("iPhone वर: खाली शेअर बटण दाबा, नंतर “Add to Home Screen” निवडा.", "On iPhone: tap the Share button, then choose “Add to Home Screen”.")}</p></footer>`;
  paintInstall();
  reveal(".board li, .steps li");
}

/* ---------- login / registration ---------- */
// the scanned barber code survives a reload or a switch to the login tab
const store = {
  v: "",
  get() { try { return sessionStorage.getItem("join") || this.v; } catch { return this.v; } },
  set(x) { this.v = x; try { x ? sessionStorage.setItem("join", x) : sessionStorage.removeItem("join"); } catch {} },
};
const mobileField = `<label>${L("मोबाईल नंबर (१० अंकी)", "Mobile number (10 digits)")}<input name="mobile" type="tel" inputmode="numeric" maxlength="10" pattern="[6-9][0-9]{9}" autocomplete="tel-national" required></label>`;
const pwField = auto => `<label>${L("पासवर्ड", "Password")}<span class="pw"><input name="password" type="password" minlength="6" autocomplete="${auto}" required><button type="button" class="eye" data-act="eye" aria-label="${L("पासवर्ड दाखवा", "Show password")}">${ico.eye}</button></span></label>`;
function authView(mode = "login", role = "customer", join = "") {
  clearInterval(timer); delete document.body.dataset.role;
  const reg = mode === "register", code = join || store.get();
  const regHref = code ? "/join/" + code : "/register";
  const fields = !reg
    ? `<label>${L("मोबाईल नंबर (ग्राहक) किंवा वापरकर्ता नाव (न्हावी)", "Mobile number (customer) or username (barber)")}<input name="username" autocomplete="username" autocapitalize="none" required></label>${pwField("current-password")}`
    : role === "barber"
      ? `<p class="hint">${L("प्रशासकाने दिलेला नोंदणी कोड येथे टाका.", "Enter the registration code the admin gave you.")}</p><label>${L("वापरकर्ता नाव", "Username")}<input name="username" autocomplete="username" autocapitalize="none" required></label><label>${L("नोंदणी कोड", "Registration code")}<input name="code" autocapitalize="characters" maxlength="12" required></label>${pwField("new-password")}`
      : code
        ? `<p class="hint" id="jb">${L("न्हाव्याची माहिती येत आहे…", "Loading barber details…")}</p><label>${L("नाव", "Name")}<input name="name" autocomplete="name" minlength="2" maxlength="80" required></label>${mobileField}${pwField("new-password")}<label>${L("सक्रियता कोड (न्हाव्याने दिला असेल तरच)", "Activation code (only if your barber gave you one)")}<input name="code" autocapitalize="characters" autocomplete="off" maxlength="12"></label>`
        : `<p class="empty">${L("नोंदणीसाठी तुमच्या न्हाव्याचा QR फोनच्या कॅमेऱ्याने स्कॅन करा.", "To register, scan your barber's QR with your phone camera.")}</p>`;
  const form = !reg || role === "barber" || code;
  $("#app").className = "authwrap";
  $("#app").innerHTML = `<div class="pole"></div><div class="authlang">${langBtn()}</div><section class="hero2"><div class="wrap"><h1 class="sr-only">${APP}</h1><a data-link href="/" class="herologo" aria-label="${L("मुख्य पान", "Home page")}"><img src="/static/logo-gold.webp" alt="${APP}" width="640" height="516"><i class="shine"></i></a><p class="lead">${L("हेअरकट साठी बुकिंग करा तेही घरबसल्या&nbsp;!!", "Book your haircut from home&nbsp;!!")}</p></div></section>
  <div class="sheet"><div class="tabs"><a data-link href="/login" class="${reg ? "" : "on"}">${L("लॉगिन", "Log in")}</a><a data-link href="${regHref}" class="${reg ? "on" : ""}">${L("नोंदणी", "Register")}</a></div>
  <form id="af">${fields}<p class="err" id="ae"></p>${form ? `<button class="primary wide">${reg ? L("नोंदणी करा", "Register") : L("लॉगिन करा", "Log in")}</button>` : ""}</form>
  ${reg ? `<p class="hint" style="text-align:center">${role === "barber" ? `<a data-link href="${regHref}">${L("ग्राहक नोंदणी", "Customer registration")}</a>` : `${L("न्हावी आहात?", "Are you a barber?")} <a data-link href="/register/barber">${L("येथे नोंदणी करा", "Register here")}</a>`}</p>` : ""}
  <button class="ghost wide" data-act="install" id="inst2" hidden style="margin-top:12px">${L("ॲप इंस्टॉल करा", "Install app")}</button><p class="hint" id="ioshint" hidden>${L("iPhone वर: खाली शेअर बटण दाबा, नंतर “Add to Home Screen” निवडा.", "On iPhone: tap the Share button, then choose “Add to Home Screen”.")}</p></div>`;
  paintInstall();
  if (reg && role === "customer" && code) api("/join/" + code).then(r => { const e = $("#jb"); if (e) e.innerHTML = `${L(`<b>${esc(r.barber)}</b> यांच्याकडे नोंदणी करा. खाते आधीच असेल तर लॉगिन करा.`, `Register with <b>${esc(r.barber)}</b>. If you already have an account, log in.`)}`; }).catch(x => { store.set(""); const e = $("#jb"); if (e) e.textContent = x.message; });
  $("#af").onsubmit = async e => {
    e.preventDefault();
    if (!form) return;
    const body = Object.fromEntries(new FormData(e.target));
    if (reg && role === "customer") body.join = code;
    try {
      me = await api(reg ? "/register/" + role : "/login", "POST", body);
      if (reg) store.set("");
      go(HOME[me.role], true);
    } catch (x) { $("#ae").textContent = x.message; }
  };
}

/* ---------- people lists ---------- */
async function loadPeople(base) {
  people = await api(base);
  if (base !== "/admin/barbers") people.forEach(p => { p.registered = !!p.registered; });
  const pending = people.filter(p => !p.registered).length;
  if (base === "/admin/barbers") stats([[people.length, L("एकूण न्हावी", "Barbers"), "", "violet"], [people.filter(p => p.registered && p.is_active && p.is_available).length, L("आता उपलब्ध", "Available now"), "", "emerald"], [pending, L("नोंदणी बाकी", "Not registered"), "", "amber"]]);
  else stats([[people.length, L("एकूण ग्राहक", "Customers"), "", "sky"], [people.filter(p => p.balance > 0).length, L("उधार असलेले", "With credit"), "", "amber"], [people.reduce((s, p) => s + Math.max(0, p.balance || 0), 0), L("एकूण उधार", "Total credit"), "₹", "rose"]]);
  put($("#people"), people.map(p => base === "/admin/barbers" ? pcard(p, base) : ccard(p, base)).join("") || EMPTY(base === "/admin/barbers" ? L('अजून कोणीही नाही. वर "नवीन" बटण दाबून सुरुवात करा.', "Nobody yet. Tap \"New\" above to start.") : L("अजून ग्राहक नाहीत. वरचा QR त्यांना स्कॅन करायला सांगा.", "No customers yet. Ask them to scan the QR above.")));
}
const stChip = p => !p.registered ? `<span class="chip warn">${L("नोंदणी बाकी", "Not registered")}</span>` : p.is_active ? `<span class="chip ok">${L("सक्रिय", "Active")}</span>` : `<span class="chip off">${L("निष्क्रिय", "Inactive")}</span>`;
const codeBox = p => p.code ? `<p class="code">${L("नोंदणी कोड:", "Registration code:")} <b>${esc(p.code)}</b> <button class="link" data-act="copy" data-v="${esc(p.code)}">${L("कॉपी करा", "Copy")}</button></p>` : "";
function manageBtns(p, base) {
  const d = `data-base="${base}" data-id="${p.id}"`;
  return `<button class="ghost mini" data-act="pEdit" ${d}>${L("बदल करा", "Edit")}</button><button class="ghost mini" data-act="pToggle" ${d} data-on="${p.is_active ? 0 : 1}">${p.is_active ? L("निष्क्रिय करा", "Deactivate") : L("सक्रिय करा", "Activate")}</button><button class="ghost mini" data-act="pCode" ${d} data-reg="${p.registered ? 1 : 0}">${p.registered ? L("पासवर्ड रीसेट", "Reset password") : L("नवीन कोड", "New code")}</button><button class="ghost mini danger" data-act="pDel" ${d}>${L("हटवा", "Delete")}</button>`;
}
function pcard(p, base) {
  const live = p.registered && p.is_active;
  return `<article data-k="p${p.id}" data-v="${p.is_active}|${p.registered}" class="card"><div class="top"><div class="id"><span class="av" style="${avs(p.name)}">${ini(p.name)}${live ? `<i class="dot ${p.is_available ? "on" : ""}"></i>` : ""}</span><div><h3>${esc(p.name)}</h3><p class="sub">@${esc(p.username)}</p></div></div><div class="chips">${stChip(p)}${live ? `<span class="chip ${p.is_available ? "ok live" : "off"}">${p.is_available ? L("उपलब्ध", "Available") : L("अनुपलब्ध", "Unavailable")}</span>` : ""}</div></div>${codeBox(p)}<div class="acts">${manageBtns(p, base)}</div></article>`;
}
function ccard(p, base) {
  const d = `data-base="${base}" data-id="${p.id}"`;
  const manage = p.shared ? `<p class="hint">${L("हा ग्राहक इतर न्हाव्यांकडेही आहे. पासवर्ड बदलण्यासाठी प्रशासकाशी संपर्क करा.", "This customer also visits another barber. Ask the admin to reset the password.")}</p>` : `<button class="ghost mini" data-act="cEdit" ${d}>${L("बदल करा", "Edit")}</button><button class="ghost mini" data-act="cPass" ${d}>${L("नवीन पासवर्ड", "New password")}</button><button class="ghost mini" data-act="pToggle" ${d} data-on="${p.is_active ? 0 : 1}">${p.is_active ? L("निष्क्रिय करा", "Deactivate") : L("सक्रिय करा", "Activate")}</button><button class="ghost mini danger" data-act="pDel" ${d}>${L("हटवा", "Delete")}</button>`;
  return `<article data-k="p${p.id}" data-v="${p.is_active}|${p.balance}|${p.approved}|${p.code || ""}" class="card"><div class="top"><div class="id"><span class="av" style="${avs(p.name)}">${ini(p.name)}</span><div><h3>${esc(p.name)}</h3><p class="sub">${p.mobile ? L("मोबाईल: ", "Mobile: ") + esc(p.mobile) : L("मोबाईल नंबर नाही", "No mobile number")}</p></div></div><div class="chips">${p.approved ? "" : `<span class="chip warn">${L("मंजुरी बाकी", "Waiting for approval")}</span>`}${p.is_active ? "" : `<span class="chip off">${L("निष्क्रिय", "Inactive")}</span>`}${p.balance > 0 ? `<span class="chip warn">${L("उधार", "Credit")} ${rs(p.balance)}</span>` : ""}</div></div>
  <div class="meta"><span>${p.visits} ${L("भेटी पूर्ण", "visits done")}</span></div>
  ${!p.registered && p.code ? `<p class="code">${L("सक्रियता कोड:", "Activation code:")} <b>${esc(p.code)}</b></p>` : ""}<div class="acts">${p.approved ? "" : `<button class="go mini" data-act="approve" data-id="${p.id}">${L("मंजूर करा", "Approve")}</button>`}${!p.registered && p.mobile ? `<button class="ghost mini" data-act="actCode" data-id="${p.id}">${L("सक्रियता कोड", "Activation code")}</button>` : ""}<button class="ghost mini" data-act="custHist" data-id="${p.id}">${L("इतिहास", "History")}</button><button class="ghost mini" data-act="udhariAdd" data-id="${p.id}" data-name="${esc(p.name)}">${L("उधार जोडा", "Add credit")}</button>${p.balance > 0 ? `<button class="go mini" data-act="pay" data-id="${p.id}" data-bal="${p.balance}" data-name="${esc(p.name)}">${L("रक्कम जमा", "Collect money")}</button>` : ""}${manage}</div></article>`;
}

/* ---------- barber: registration QR (one permanent QR for all of this barber's customers) ---------- */
let joinQR = null;
const joinHtml = q => `<p class="sub">${L("ग्राहकाने हा QR फोनच्या कॅमेऱ्याने स्कॅन करून नाव, मोबाईल नंबर आणि पासवर्ड टाकावा. हा QR नेहमी तोच राहतो, त्यामुळे दुकानात छापून लावा.", "The customer scans this QR with their phone camera and enters name, mobile number and password. The QR never changes, so print it and put it up in the shop.")}</p><img class="qrbig" src="${q.card}" alt="${esc(q.name)} ${L("— ग्राहक नोंदणी QR", "— customer registration QR")}"><div class="row"><a class="gold" download="${esc(q.file)}" href="${q.card}">${L("QR डाउनलोड करा", "Download QR")}</a><button class="ghost" data-act="copy" data-v="${esc(q.url)}">${L("लिंक कॉपी करा", "Copy link")}</button></div>`;
async function qrCard(src, name) {  // the printable picture: studio, barber name, QR (drawn here so Marathi names render correctly)
  const img = new Image(); img.src = src; await img.decode();
  const hint = L("स्कॅन करून नोंदणी करा", "Scan to register"), font = px => `700 ${px}px Mukta, "Noto Sans Devanagari", sans-serif`;
  await document.fonts?.load(font(40), name + hint).catch(() => {});
  const w = Math.max(img.width, 480), c = document.createElement("canvas"), x = c.getContext("2d");
  c.width = w; c.height = img.height + 230;
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = "#000"; x.textAlign = "center"; x.textBaseline = "middle";
  const line = (text, y, px) => { do x.font = font(px); while (x.measureText(text).width > w - 40 && --px > 14); x.fillText(text, w / 2, y, w - 40); };
  line(APP, 45, 34); line(name, 110, 54);
  x.drawImage(img, (w - img.width) / 2, 150);
  line(hint, img.height + 185, 32);
  return c.toDataURL("image/png");
}
async function getJoinQR() {
  if (joinQR?.id === me.id && joinQR.name === me.name) return joinQR;
  const q = await api("/barber/join-qr"), safe = me.name.replace(/[^\p{L}\p{M}\p{N} _-]/gu, "").trim();
  return (joinQR = { ...q, id: me.id, name: me.name, file: `QR ${safe || "barber"}.png`, card: await qrCard(q.image, me.name) });
}

/* ---------- admin ---------- */
function adminView() {
  layout(`<h2 class="hi"><span class="gname">${L("प्रशासक पॅनेल", "Admin panel")}</span></h2><p class="lead">${L("न्हावी जोडा, बदला आणि व्यवस्थापित करा.", "Add, edit and manage barbers.")}</p><div id="stats" class="stats"></div>`,
    `<a data-link href="/admin/site" class="ghost wide" style="margin-bottom:14px">${ico.edit} ${L("मुख्य पान बदला", "Edit homepage")}</a><button class="ghost wide" data-act="aReset" style="margin-bottom:14px">${L("ग्राहकाचा पासवर्ड बदला", "Reset a customer password")}</button><div class="sechead"><h2 class="sec">${L("न्हावी", "Barbers")}</h2><button class="primary" data-act="pAdd" data-base="/admin/barbers">${ico.plus} ${L("नवीन न्हावी", "New barber")}</button></div><div id="people">${SKEL}</div>`);
  poll(() => loadPeople("/admin/barbers"));
}

/* ---------- admin: public homepage content ---------- */
const sitePhone = n => `<div class="srow"><input class="sphone" type="tel" inputmode="numeric" maxlength="10" pattern="[6-9][0-9]{9}" value="${esc(n)}" aria-label="${L("मोबाईल नंबर", "Mobile number")}" required><button type="button" class="ghost mini danger" data-act="siteDel">${L("हटवा", "Delete")}</button></div>`;
const siteService = x => `<div class="srow ssv"><input type="checkbox" class="sshow" ${x.show ? "checked" : ""} aria-label="${L("मुख्य पानावर दाखवा", "Show on homepage")}"><input class="smr" value="${esc(x.mr)}" placeholder="मराठी नाव" aria-label="${L("सेवेचे मराठी नाव", "Service name in Marathi")}" minlength="2" maxlength="40" required><input class="sen" value="${esc(x.en)}" placeholder="English name" aria-label="${L("सेवेचे इंग्रजी नाव", "Service name in English")}" minlength="2" maxlength="40" required><button type="button" class="ghost mini danger" data-act="siteDel">${L("हटवा", "Delete")}</button></div>`;
async function siteView() {
  layout(`<h2 class="hi"><span class="gname">${L("मुख्य पान", "Homepage")}</span></h2><p class="lead">${L("लॉगिन करण्यापूर्वी सर्वांना दिसणारी माहिती.", "What everyone sees before logging in.")}</p>`,
    `<a data-link href="/admin" class="link">${L("← मागे", "← Back")}</a><form id="site">${SKEL}</form>`);
  const site = await api("/admin/site").catch(e => (toast(e.message, true), null)), f = $("#site");
  if (!site || !f) return;
  f.innerHTML = `<article class="card"><h3>${L("पत्ता", "Address")}</h3>
    <label>${L("मराठीत", "In Marathi")}<textarea name="address_mr" rows="3" maxlength="250" required>${esc(site.address_mr)}</textarea></label>
    <label>${L("इंग्रजीत", "In English")}<textarea name="address_en" rows="3" maxlength="250" required>${esc(site.address_en)}</textarea></label>
    <label>${L("Google Maps लिंक (ऐच्छिक)", "Google Maps link (optional)")}<input name="map_url" type="url" value="${esc(site.map_url)}" placeholder="https://maps.app.goo.gl/…"></label></article>
    <article class="card"><h3>${L("आठवण सूचना", "Turn reminder")}</h3><label>${L("नंबर येण्याच्या किती मिनिटे आधी", "Minutes before the turn")}<select name="remind_minutes">${[5, 10, 15, 30, 60].map(n => `<option value="${n}" ${site.remind_minutes === n ? "selected" : ""}>${mins(n)}</option>`).join("")}</select></label></article>
    <article class="card"><h3>${L("संपर्क नंबर", "Contact numbers")}</h3><div id="sphones">${site.phones.map(sitePhone).join("")}</div><button type="button" class="ghost mini" data-act="sitePhone">${ico.plus} ${L("नंबर जोडा", "Add number")}</button></article>
    <article class="card"><h3>${L("सेवा", "Services")}</h3><p class="sub">${L("खूण केलेल्या सेवा मुख्य पानावर दिसतात.", "Ticked services appear on the homepage.")}</p><div id="ssvs">${site.services.map(siteService).join("")}</div><button type="button" class="ghost mini" data-act="siteService">${ico.plus} ${L("सेवा जोडा", "Add service")}</button></article>
    <p class="err"></p><button class="primary wide">${L("जतन करा", "Save")}</button>`;
  f.onsubmit = async e => {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(f)), body = { ...fields, remind_minutes: +fields.remind_minutes, phones: $$(".sphone", f).map(i => i.value), services: $$(".ssv", f).map(r => ({ show: $(".sshow", r).checked, mr: $(".smr", r).value, en: $(".sen", r).value })) };
    try { await api("/admin/site", "PUT", body); $(".err", f).textContent = ""; toast(L("मुख्य पान जतन केले", "Homepage saved")); }
    catch (x) { $(".err", f).textContent = x.message; }
  };
}

/* ---------- barber: today / customers ---------- */
function barberView(tab) {
  layout(`<h2 class="hi">${L("नमस्कार,", "Hello,")}<br><span class="gname">${esc(me.name)}</span></h2><div id="pushbar"></div><section id="shop"></section><section id="av"></section><div id="lunch"></div><div id="stats" class="stats"></div>`,
    tab === "today" ? `<button class="gold wide" data-act="walkin" style="margin-bottom:10px">${ico.plus} ${L("थेट आलेला ग्राहक जोडा", "Add walk-in customer")}</button><button class="ghost wide" data-act="joinqr" style="margin-bottom:10px">${ico.qr} ${L("ग्राहक नोंदणी QR", "Customer registration QR")}</button><div id="today">${SKEL}</div>` : `<article class="card qrcard" id="joinbox"></article><h2 class="sec">${L("माझे ग्राहक", "My customers")}</h2><div id="people">${SKEL}</div>`, nav(BNAV));
  paintShop(); paintAvail(); paintLunch(); pushBanner();
  if (tab !== "today") run(async () => { const q = await getJoinQR(), e = $("#joinbox"); if (e) e.innerHTML = `<h3>${L("ग्राहक नोंदणी QR", "Customer registration QR")}</h3>${joinHtml(q)}`; });
  poll(tab === "today" ? loadToday : () => loadPeople("/barber/customers"));
}
function paintShop() {
  const el = $("#shop"); if (!el) return;
  const on = me.shop_open;
  patch(el, `<article class="card shop ${on ? "on" : ""}"><div class="top"><div><h3>${on ? L("दुकान उघडे आहे", "The shop is open") : me.off_today ? L("आज सुट्टी आहे", "Today is a holiday") : me.closed_today ? L("आज दुकान बंद आहे", "The shop is closed today") : L("दुकान अजून उघडलेले नाही", "The shop is not open yet")}</h3><p class="sub">${L("वेळ:", "Hours:")} ${fmtT(me.open_time)} ${L("ते", "to")} ${fmtT(me.close_time)} ${L("· बंद होण्याच्या वेळी आपोआप बंद", "· closes automatically")}</p></div><span class="chip ${on ? "ok live" : "off"}">${on ? L("उघडे", "Open") : L("बंद", "Closed")}</span></div>
  <div class="row">${on ? `<button class="ghost danger" data-act="shopClose">${L("दुकान बंद करा", "Close shop")}</button>` : `<button class="go" data-act="shopOpen">${L("दुकान उघडा", "Open shop")}</button>${me.closed_today || me.off_today ? (new Date().toTimeString().slice(0, 5) < me.close_time ? `<button class="ghost" data-act="dayBack">${L("आजची सुट्टी रद्द करा", "Remove today's day off")}</button>` : "") : `<button class="ghost" data-act="shopOff">${L("आज सुट्टी", "Holiday today")}</button>`}`}<button class="ghost" data-act="shopHours">${ico.edit} ${L("वेळ बदला", "Change time")}</button><button class="ghost" data-act="offDays">${L("सुट्टीचे दिवस", "Days off")}</button></div>${offChips(me)}</article>`);
}
const WEEK = [L("सोमवार", "Monday"), L("मंगळवार", "Tuesday"), L("बुधवार", "Wednesday"), L("गुरुवार", "Thursday"), L("शुक्रवार", "Friday"), L("शनिवार", "Saturday"), L("रविवार", "Sunday")];
function offText(x) {
  const w = (x.weekly_off || []).map(i => WEEK[i]).join(", "), d = (x.holidays || []).slice(0, 4).map(fmtD).join(", ");
  return [w && L("साप्ताहिक सुट्टी: ", "Weekly off: ") + w, d && L("सुट्टी: ", "Holidays: ") + d].filter(Boolean).join("<br>");
}
function offChips(x) {  // saved days off; tapping one removes it
  const chip = (kind, v, label) => `<button type="button" class="ghost mini" data-act="offRemove" data-kind="${kind}" data-v="${v}" data-label="${label}" aria-label="${L("सुट्टी हटवा: ", "Remove day off: ")}${label}">${label} ✕</button>`;
  const all = [...(x.weekly_off || []).map(i => chip("weekly", i, L("दर ", "Every ") + WEEK[i])), ...(x.holidays || []).map(d => chip("date", d, fmtD(d)))];
  return all.length ? `<p class="hint">${L("नोंदवलेल्या सुट्ट्या (हटवण्यासाठी दाबा):", "Saved days off (tap to remove):")}</p><div class="chipsrow">${all.join("")}</div>` : "";
}
function offDialog() {
  let dates = [...(me.holidays || [])];
  const d = modal(`<h3>${L("सुट्टीचे दिवस", "Days off")}</h3><p class="sub">${L("या दिवशी ग्राहकांना वेळ आरक्षित करता येणार नाही.", "Customers cannot reserve times on these days.")}</p>
  <h2 class="sec2">${L("दर आठवड्याला", "Every week")}</h2><div class="days">${WEEK.map((n, i) => `<label class="day"><input type="checkbox" value="${i}" ${me.weekly_off?.includes(i) ? "checked" : ""}> ${n}</label>`).join("")}</div>
  <h2 class="sec2">${L("ठराविक तारीख", "Specific dates")}</h2><div class="srow"><input id="hd" type="date" aria-label="${L("तारीख", "Date")}"><button type="button" class="ghost mini" id="hadd">${L("जोडा", "Add")}</button></div><div id="hlist"></div><p class="err"></p>
  <div class="row"><button class="ghost" data-act="close">${L("मागे", "Back")}</button><button class="primary" id="ogo">${L("जतन करा", "Save")}</button></div>`);
  const paint = () => { $("#hlist", d).innerHTML = dates.map(x => `<button type="button" class="ghost mini" data-x="${x}" aria-label="${L("हटवा", "Remove")}">${fmtD(x)} ✕</button>`).join(" "); $$("#hlist button", d).forEach(b => b.onclick = () => { dates = dates.filter(x => x !== b.dataset.x); paint(); }); };
  const t = new Date(); $("#hd", d).min = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  $("#hadd", d).onclick = () => { const v = $("#hd", d).value; if (v && !dates.includes(v)) { dates.push(v); dates.sort(); paint(); } };
  paint();
  $("#ogo", d).onclick = async () => {
    if ($("#hd", d).value) $("#hadd", d).click();  // a date picked but not yet added still counts
    try { const r = await api("/barber/shop/offdays", "PUT", { weekly: $$(".day input:checked", d).map(i => +i.value), dates }); Object.assign(me, r); d.close(); paintShop(); toast(L("सुट्टीचे दिवस जतन केले", "Days off saved") + (r.affected ? L(` — ${r.affected} ग्राहकांना कळवले`, ` — ${r.affected} customers told`) : "")); refresh(); }
    catch (x) { $(".err", d).textContent = x.message; }
  };
}
async function walkInDialog(at) {
  const [d, [list, sv, day]] = await sheet(() => Promise.all([api("/barber/customers"), api("/barber/services"), api("/slots")]));
  const times = [...new Set([at, ...day.slots.filter(x => x.free).map(x => x.time)].filter(Boolean))].sort();
  const on = sv.filter(x => x.is_active && x.price);
  d.innerHTML = (`<form><h3>${L("थेट आलेला ग्राहक", "Walk-in customer")}</h3>
  <label>${L("आधीचा ग्राहक (ऐच्छिक)", "Existing customer (optional)")}<select name="customer_id"><option value="">${L("— नवीन ग्राहक —", "— New customer —")}</option>${list.filter(c => c.is_active).map(c => `<option value="${c.id}">${esc(c.name)}${c.mobile ? " · " + esc(c.mobile) : ""}</option>`).join("")}</select></label>
  <div id="wnew"><label>${L("नाव", "Name")}<input name="name" minlength="2" maxlength="80" required></label><label>${L("मोबाईल नंबर (ऐच्छिक)", "Mobile number (optional)")}<input name="mobile" type="tel" inputmode="numeric" maxlength="10" pattern="[6-9][0-9]{9}"></label></div>
  <label>${L("कधी", "When")}<select name="time"><option value="">${L("रांगेत (पुढील मोकळ्या वेळी)", "In the queue (next free moment)")}</option>${times.map(t => `<option value="${t}" ${t === at ? "selected" : ""}>${L("आज", "Today")} ${fmtT(t)}</option>`).join("")}</select></label>
  <h2 class="sec2">${L("सेवा", "Services")}</h2><div class="days">${on.map(x => `<label class="day"><input type="checkbox" class="wsv" value="${x.id}"> ${esc(x.name)} · ${rs(x.price)}</label>`).join("") || EMPTY(L("आधी सेवा पानावर सेवा चालू करा.", "First switch on a service on the Services page."))}</div><p class="err"></p>
  <div class="row"><button type="button" class="ghost" data-act="close">${L("मागे", "Back")}</button><button class="primary">${L("ग्राहक जोडा", "Add customer")}</button></div></form>`);
  const sel = $("[name=customer_id]", d);
  sel.onchange = () => { $("#wnew", d).hidden = !!sel.value; $("[name=name]", d).required = !sel.value; };
  $("form", d).onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target)), ids = $$(".wsv:checked", d).map(i => +i.value);
    if (!ids.length) { $(".err", d).textContent = L("किमान एक सेवा निवडा", "Choose at least one service"); return; }
    try { const who = f.customer_id ? { customer_id: +f.customer_id } : { name: f.name, mobile: f.mobile }; const r = await api("/barber/walkin", "POST", { ...who, service_ids: ids, time: f.time || null }); d.close(); toast(f.time ? L(`${r.name} यांना ${fmtT(f.time)} ची वेळ दिली`, `${r.name} added at ${fmtT(f.time)}`) : L(`${r.name} रांगेत जोडले`, `${r.name} added to the queue`)); refresh(); }
    catch (x) { $(".err", d).textContent = x.message; }
  };
}
function paintAvail() {
  const el = $("#av"); if (!el) return;
  el.hidden = !me.shop_open;
  const on = me.is_available && !me.full;
  el.className = "avail" + (on ? " on" : "");
  patch(el, `<div><b>${on ? L("तुम्ही उपलब्ध आहात", "You are available") : L("तुम्ही अनुपलब्ध आहात", "You are unavailable")}</b><p class="sub">${me.full ? L("आजची शेवटची सेवा सुरू आहे, आज नवीन बुकिंग बंद", "Last service of the day in progress; no new bookings today") : on ? L("ग्राहक तुमच्याकडे बुकिंग करू शकतात", "Customers can book with you") : L("आज नवीन बुकिंग करता येणार नाही", "No new bookings today")}</p></div><button class="sw" role="switch" aria-checked="${!!me.is_available}" aria-label="${L("उपलब्धता", "Availability")}" data-act="avail"></button>`);
}
const metaRow = a => `<div class="meta"><span>${rs(a.total)}</span><span>${L("अंदाजे", "Approx.")} ${mins(a.duration)}</span></div>`;
let running = false;
const fmtClock = x => { x = Math.max(0, Math.floor(x)); const h = Math.floor(x / 3600), m = Math.floor(x % 3600 / 60), p = n => String(n).padStart(2, "0"); return (h ? h + ":" : "") + p(m) + ":" + p(x % 60); };
setInterval(() => $$(".tmr").forEach(e => { e.textContent = fmtClock(+e.dataset.s + (Date.now() - +e.dataset.t) / 1000); }), 1000);
const head = a => `<div class="top"><div class="id"><span class="av" style="${avs(a.customer)}">${ini(a.customer)}</span><div><h3>${esc(a.customer)}</h3><p class="sub">${esc(a.mobile || "")}</p></div></div>`;
const prio = a => a.priority ? `<p class="delay">${L("पहिले प्राधान्य — आधी दुकान बंद असल्याने सेवा मिळाली नव्हती", "First priority — missed earlier because the shop was closed")}</p>` : "";
function apptCard(a) {
  byId[a.id] = a;
  const notYet = a.kind === "slot" && a.can_start === false, lock = running || notYet || !me.shop_open;
  const note = !me.shop_open ? L("सेवा सुरू करण्यासाठी आधी दुकान उघडा.", "Open the shop before starting a service.") : notYet ? L(`ही भेट ${fmtT(a.time)} ची आहे, ${mins(a.starts_in)} नंतर सुरू करता येईल. आधी घ्यायची असल्यास "वेळ बदला" वापरा.`, `This visit is at ${fmtT(a.time)}; you can start it in ${mins(a.starts_in)}. To take it earlier, use "Reschedule".`) : running ? L("आधी सुरू असलेली सेवा पूर्ण करा.", "Finish the service in progress first.") : "";
  return `<article data-k="a${a.id}" data-v="${a.pos}|${a.date}|${a.time}|${!!a.early}" class="card">${head(a)}<span class="chip">${a.kind === "queue" ? L("रांगेत क्र. ", "Queue no. ") + a.pos : fmtD(a.date) + ", " + fmtT(a.time)}</span></div><p class="lines">${esc(a.items.join(", "))}</p>${metaRow(a)}${prio(a)}${a.kind === "queue" && a.wait ? `<p class="sub">${L("आरक्षित वेळा धरून अंदाजे प्रतीक्षा", "Expected wait, allowing for reserved times")}: ${mins(a.wait)}</p>` : ""}
  ${a.delay >= 5 ? `<p class="delay">${L("अंदाजे सुरू होण्याची वेळ", "Expected start time")} ${fmtT(a.eta)} ${L("— सुमारे", "— about")} ${a.delay} ${L("मिनिटे उशीर", "min late")}</p>` : ""}
  ${a.early ? `<div class="offer"><span>${L("तुम्ही मोकळे आहात. ही भेट", "You are free. This visit can move to")} ${fmtT(a.early.time)} ${L("ला आधी घेता येईल.", "instead.")}</span><button class="gold mini" data-act="prepone" data-id="${a.id}" data-date="${a.early.date}" data-time="${a.early.time}">${L("आधी घ्या", "Take earlier")}</button></div>` : ""}
  <div class="row three"><button class="go" data-act="start" data-id="${a.id}" ${lock ? "disabled" : ""}>${L("स्वीकारा व सुरू करा", "Accept & start")}</button><button class="ghost" data-act="resch" data-id="${a.id}">${L("वेळ बदला", "Change time")}</button><button class="ghost danger" data-act="bcancel" data-id="${a.id}">${L("रद्द करा", "Cancel")}</button></div>${note ? `<p class="hint" style="margin:8px 2px 0">${note}</p>` : ""}</article>`;
}
function runCard(a) {
  a._t = Date.now(); byId[a.id] = a;
  return `<article data-k="a${a.id}" data-v="run" class="card running">${head(a)}<span class="chip ok live">${L("सुरू आहे", "In progress")}</span></div><p class="lines">${esc(a.items.join(", "))}</p>
  <div class="timer"><b class="tmr" data-s="${a.elapsed}" data-t="${a._t}">${fmtClock(a.elapsed)}</b><span>${L("लागलेला वेळ (अंदाजे", "Time taken (estimate")} ${mins(a.duration)})</span></div>${metaRow(a)}
  <div class="row"><button class="go" data-act="done" data-id="${a.id}">${ico.check} ${L("पूर्ण झाले", "Done")}</button><button class="ghost danger" data-act="bcancel" data-id="${a.id}">${L("रद्द करा", "Cancel")}</button></div></article>`;
}
function paintLunch() {
  const el = $("#lunch"); if (!el) return;
  const set = me.lunch_start && me.lunch_end;
  patch(el, `<button class="lunchbar" data-act="lunch"><span class="lic">${ico.lunch}</span><span class="lt"><b>${L("जेवणाची वेळ", "Lunch time")}</b><small>${set ? fmtT(me.lunch_start) + L(" ते ", " to ") + fmtT(me.lunch_end) + L(" — या वेळेत स्लॉट दिसणार नाहीत", " — no slots shown in this time") : L("ठरवलेली नाही — ठरवण्यासाठी दाबा", "Not set — tap to set")}</small></span><span class="chev">${ico.edit}</span></button>`);
}
function lunchDialog() {
  const d = modal(`<h3>${L("जेवणाची वेळ", "Lunch time")}</h3><p class="sub">${L("या वेळेत ग्राहकांना तुमचे बुकिंग स्लॉट दिसणार नाहीत.", "Customers will not see your booking slots during this time.")}</p>
  <label>${L("सुरू", "Start")}<input id="ls" type="time" value="${me.lunch_start || "13:00"}"></label><label>${L("संपते", "End")}<input id="le" type="time" value="${me.lunch_end || "14:00"}"></label><p class="err"></p>
  <div class="row"><button class="ghost" data-act="close">${L("मागे", "Back")}</button><button class="primary" id="lgo">${L("जतन करा", "Save")}</button></div>
  ${me.lunch_start ? `<button class="link" id="lclr" style="margin-top:14px;color:var(--muted)">${L("जेवणाची वेळ काढून टाका", "Remove lunch time")}</button>` : ""}`);
  const save = async body => {
    try { const r = await api("/barber/lunch", "PUT", body); Object.assign(me, r); d.close(); paintLunch(); toast(body.start ? L("जेवणाची वेळ जतन केली", "Lunch time saved") + (r.conflicts ? ` ${L("— या वेळेतील", "—")} ${r.conflicts} ${L("भेटींच्या ग्राहकांना वेळ बदलायला कळवले", "affected customers were asked to change their time")}` : "") : L("जेवणाची वेळ काढली", "Lunch time removed")); refresh(); }
    catch (x) { $(".err", d).textContent = x.message; }
  };
  $("#lgo", d).onclick = () => save({ start: $("#ls", d).value, end: $("#le", d).value });
  $("#lclr", d)?.addEventListener("click", () => save({ start: null, end: null }));
}
async function loadToday() {
  const d = await api("/barber/appointments"), s = d.summary;
  running = d.running.length > 0;
  Object.assign(me, d.shop, { is_available: d.available, full: d.full });
  paintShop(); paintAvail();
  stats([[s.done, L("आज पूर्ण", "Done today"), "", "violet"], [s.collected, L("आज जमा", "Collected today"), "₹", "emerald"], [s.outstanding, L("एकूण उधार", "Total credit"), "₹", "rose"]]);
  const cl = d.claims || [];
  $("a[href='/barber']")?.setAttribute("data-n", cl.length);
  const unb = d.unbilled || [];
  const free = (d.freed || []).map(f => `<article data-k="f${f.time}" class="card freed"><div><h3>${fmtT(f.time)} ${L("ची वेळ मोकळी", "is free")}</h3><p class="sub">${L(`${esc(f.name || "ग्राहक")} यांनी सोडली`, `Given up by ${esc(f.name || "a customer")}`)}</p></div><button class="gold mini" data-act="walkin" data-time="${f.time}">${ico.plus} ${L("थेट ग्राहक जोडा", "Add walk-in")}</button></article>`).join("");
  const wait = (d.pending || []).map(c => `<article data-k="w${c.id}" class="card"><div class="top"><div class="id"><span class="av" style="${avs(c.name)}">${ini(c.name)}</span><div><h3>${esc(c.name)}</h3><p class="sub">${L("मोबाईल: ", "Mobile: ")}${esc(c.mobile || "")}</p></div></div></div><div class="row"><button class="go" data-act="approve" data-id="${c.id}">${L("मंजूर करा", "Approve")}</button><button class="ghost danger" data-act="reject" data-id="${c.id}" data-name="${esc(c.name)}">${L("नाकारा", "Reject")}</button></div></article>`).join("");
  put($("#today"), (wait ? `<h2 class="sec">${L("नवीन ग्राहक: मंजुरी द्या", "New customers: approve")}</h2>${wait}` : "") + (free ? `<h2 class="sec">${L("मोकळ्या झालेल्या वेळा", "Freed times")}</h2>${free}` : "") + (unb.length ? `<h2 class="sec">${L("पेमेंट नोंदवा", "Record payment")} <span class="count" data-tick>${unb.length}</span></h2>${unb.map(unbilledCard).join("")}` : "") + (cl.length ? `<h2 class="sec">${L("पेमेंट पडताळणी", "Payments to check")} <span class="count" data-tick>${cl.length}</span></h2>${cl.map(claimCard).join("")}` : "") + (running ? `<h2 class="sec">${L("सध्या सुरू", "In progress")}</h2>${d.running.map(runCard).join("")}` : "") + `<h2 class="sec">${L("रांग", "Queue")} <span class="count" data-tick>${d.queue.length}</span></h2>${d.queue.map(apptCard).join("") || EMPTY(L("रांगेत कोणीही नाही.", "Nobody in the queue."))}<h2 class="sec">${L("आरक्षित वेळा", "Reserved times")} <span class="count" data-tick>${d.slots.length}</span></h2>${d.slots.map(apptCard).join("") || EMPTY(L("आरक्षित वेळा नाहीत.", "No reserved times."))}`);
}

function unbilledCard(a) {
  byId[a.id] = a;
  return `<article data-k="a${a.id}" data-v="unbilled" class="card">${head(a)}<span class="chip warn">${L("पेमेंट बाकी", "Payment pending")}</span></div><p class="lines">${esc(a.items.join(", "))}</p>${metaRow(a)}<p class="sub">${L("दुकान बंद होताना आपोआप पूर्ण झाले (", "Completed automatically when the shop closed (")}${esc(a.when)}).</p><div class="row"><button class="go" data-act="done" data-id="${a.id}">${L("पेमेंट नोंदवा", "Record payment")}</button><button class="ghost danger" data-act="voidv" data-id="${a.id}">${L("सेवा झाली नाही", "Service did not happen")}</button></div></article>`;
}
async function shopCall(path, msg) {
  const r = await api("/barber/shop/" + path, "POST", {});
  Object.assign(me, r); if (path === "close") me.full = false;
  paintShop(); paintAvail();
  toast(r.moved ? `${L("दुकान उघडले.", "Shop opened.")} ${r.moved} ${L("भेटींच्या वेळा बदलल्या, ग्राहकांना कळवले", "visit times changed; customers informed")}` : msg); refresh();
}
function hoursDialog() {
  const d = modal(`<h3>${L("दुकानाची वेळ", "Shop hours")}</h3><p class="sub">${L("रोज उघडण्याची आणि बंद होण्याची वेळ. बंद होण्याच्या वेळी दुकान आपोआप बंद होते आणि सुरू असलेली सेवा पूर्ण नोंदवली जाते.", "Daily opening and closing times. At closing time the shop closes by itself and the service in progress is marked complete.")}</p>
  <label>${L("उघडण्याची वेळ", "Opening time")}<input id="ho" type="time" value="${me.open_time}"></label><label>${L("बंद होण्याची वेळ", "Closing time")}<input id="hc" type="time" value="${me.close_time}"></label><p class="err"></p><div class="row"><button class="ghost" data-act="close">${L("मागे", "Back")}</button><button class="primary" id="hgo">${L("जतन करा", "Save")}</button></div>`);
  $("#hgo", d).onclick = async () => {
    try { const r = await api("/barber/shop/hours", "PUT", { open: $("#ho", d).value, close: $("#hc", d).value }); Object.assign(me, r); d.close(); paintShop(); toast(L("वेळ जतन केली", "Hours saved") + (r.conflicts ? ` — ${r.conflicts} ${L("भेटी या वेळेत बसत नाहीत, ग्राहकांना कळवले", "visits no longer fit; customers were told")}` : "")); refresh(); }
    catch (x) { $(".err", d).textContent = x.message; }
  };
}

/* ---------- barber: bill, cancel, reschedule, customer history, payments ---------- */
let pmode = "full";
function billDialog(a) {
  method = "cash"; pmode = "full";
  const d = modal(`<h3>${L("बिल —", "Bill —")} ${esc(a.customer)}</h3><div class="bill">${a.lines.map(i => `<div class="ln"><span>${esc(i.name)}</span><b>${rs(i.price)}</b></div>`).join("")}<div class="ln tot"><span>${L("एकूण", "Total")}</span><b>${rs(a.total)}</b></div></div>
  <div class="took">${L("लागलेला वेळ:", "Time taken:")} <b>${a.pay_pending ? mins(a.taken || 0) : fmtClock(a.elapsed + (Date.now() - a._t) / 1000)}</b> <small>${L("(अंदाजे", "(estimate")} ${mins(a.duration)})</small></div>
  <div class="seg" id="pseg"></div>
  <div id="amtbox"><label>${L("भरलेली रक्कम (₹)", "Amount paid (₹)")}<input id="paid" type="number" inputmode="numeric" min="0" max="${a.total}" value="${a.total}"></label></div>
  <div class="seg" id="mseg">${mseg()}</div><button type="button" class="ghost wide mini" data-act="showqr" id="qrbtn">${ico.qr} ${L("ग्राहकाला पेमेंट QR दाखवा", "Show payment QR to customer")}</button><p id="due" class="duehint"></p><p class="err"></p>
  <div class="row"><button class="ghost" data-act="close">${L("मागे", "Back")}</button><button class="go" id="bgo">${ico.check} ${L("पूर्ण करा", "Complete")}</button></div>`);
  const inp = $("#paid", d); d._a = a;
  d._upd = () => {
    $("#pseg", d).innerHTML = [["full", L("पूर्ण भरले", "Paid in full")], ["part", L("अंशतः", "Part")], ["udhari", L("पूर्ण उधार", "All on credit")]].map(([k, l]) => `<button type="button" class="${pmode === k ? "on" : ""}" data-act="pmode" data-m="${k}">${l}</button>`).join("");
    $("#amtbox", d).hidden = pmode !== "part"; $("#mseg", d).hidden = pmode === "udhari"; $("#qrbtn", d).hidden = pmode === "udhari";
    d._paid = pmode === "full" ? a.total : pmode === "udhari" ? 0 : Math.max(0, Math.min(a.total, +inp.value || 0));
    const due = a.total - d._paid, e = $("#due", d);
    e.textContent = due ? L(`बाकी ${rs(due)} उधार म्हणून ${a.customer} यांच्या खात्यात नोंदवले जाईल`, `${rs(due)} will be added to ${a.customer}'s account as credit`) : L("पूर्ण रक्कम मिळाली", "Full amount received");
    e.className = "duehint " + (due ? "warn" : "ok");
  };
  inp.oninput = d._upd; d._upd();
  $("#bgo", d).onclick = async () => { try { await api(`/appointments/${a.id}/complete`, "POST", { paid: d._paid, method }); d.close(); toast(L("पूर्ण झाले, वेळ व बिल नोंदवले", "Done; time and bill recorded")); refresh(); } catch (x) { $(".err", d).textContent = x.message; } };
}
function cancelDialog(a, path = "cancel") {
  const chips = [L("न्हावी उपलब्ध नाहीत", "Barber not available"), L("काही अडचण आली", "Something came up"), L("वेळ जुळत नाही", "Time does not work"), L("दुकान बंद आहे", "Shop is closed")];
  const d = modal(`<h3>${L("भेट रद्द करा", "Cancel booking")}</h3><p class="sub">${L(`${esc(a.customer)} यांना कारणासह सूचना जाईल.`, `${esc(a.customer)} will be notified with the reason.`)}</p><div class="chipsrow">${chips.map(c => `<button type="button" class="ghost mini" data-act="reason" data-v="${c}">${c}</button>`).join("")}</div><label>${L("कारण", "Reason")}<input id="why" maxlength="200" placeholder="${L("कारण लिहा", "Write a reason")}"></label><p class="err"></p>
  <div class="row"><button class="ghost" data-act="close">${L("मागे", "Back")}</button><button class="primary" id="cgo">${L("भेट रद्द करा", "Cancel booking")}</button></div>`);
  $("#cgo", d).onclick = async () => { try { await api(`/appointments/${a.id}/${path}`, "POST", { reason: $("#why", d).value }); d.close(); toast(L("भेट रद्द केली, ग्राहकाला सूचना गेली", "Booking cancelled; customer notified")); refresh(); } catch (x) { $(".err", d).textContent = x.message; } };
}
async function loadResch(date) {
  const r = await api(`/slots?duration=${rsch.a.duration || 30}&exclude=${rsch.a.id}${rsch.mine ? "&barber_id=" + rsch.a.barber_id : ""}${date ? "&date=" + date : ""}`);
  Object.assign(rsch, { dates: r.dates, date: r.date, slots: r.slots, note: r.note, time: null }); paintResch();
}
function paintResch() {
  const d = $("#rs"); if (!d) return;
  const keep = $("#rwhy", d)?.value || "", st = d.scrollTop, a = rsch.a;
  patch(d, `<h3>${L("वेळ बदला —", "Change time —")} ${esc(rsch.mine ? a.barber : a.customer)}</h3><p class="sub">${L("लागणारा वेळ:", "Time needed:")} ${mins(a.duration)}</p><p class="hint" style="margin:6px 2px">${!rsch.mine ? L("आधीची वेळ निवडल्यास भेट लवकर होईल आणि जुनी वेळ लगेच मोकळी होईल.", "Picking an earlier time brings the visit forward and frees the old time at once.") : a.kind === "queue" ? L("नवीन वेळ घेतल्यास रांगेतील तुमची जागा सोडली जाईल.", "Choosing a time gives up your place in the queue.") : L("नवीन वेळ निवडताच जुनी वेळ लगेच मोकळी होईल.", "Your old time is freed as soon as you pick a new one.")}</p>${dateChips(rsch.dates, rsch.date, "rdate")}${slotsOrNote(rsch.slots, rsch.time, "rpick", rsch.note, rsch.date)}
  <label>${L("कारण (ऐच्छिक)", "Reason (optional)")}<input id="rwhy" maxlength="200" value="${esc(keep)}"></label><p class="err"></p><div class="row"><button class="ghost" data-act="close">${L("मागे", "Back")}</button><button class="primary" data-act="rgo" ${rsch.time ? "" : "disabled"}>${L("वेळ बदला", "Change time")}</button></div>`);
  d.scrollTop = st;
}
const fixBtn = a => a.status === "completed" && !a.pay_pending ? `<button class="link" data-act="fixBill" data-id="${a.id}" data-total="${a.total}" data-paid="${a.paid}">${L("बिल दुरुस्त करा", "Correct bill")}</button>` : "";
const delBtn = p => p.manual ? ` <button class="link" data-act="delEntry" data-id="${p.id}">${L("हटवा", "Remove")}</button>` : "";
const hline = a => `<div class="hl"><div><b>${esc(a.items.join(", ") || "—")}</b><small>${esc(a.when)}${a.reason ? L(" — कारण: ", " — Reason: ") + esc(a.reason) : ""}${a.taken ? L(" — लागला ", " — took ") + mins(a.taken) : ""}</small></div><div class="r"><b>${rs(a.total)}</b>${statusChip(a)}${fixBtn(a)}</div></div>`;
async function custHist(id) {
  const [d, h] = await sheet(() => api(`/barber/customers/${id}/history`));
  d.innerHTML = (`<h3>${esc(h.name)}</h3><div class="sum"><div><small>${L("उधार बाकी", "Credit due")}</small><b class="${h.balance > 0 ? "red" : ""}">${rs(h.balance)}</b></div><div><small>${L("एकूण भेटी", "Total visits")}</small><b>${h.rows.filter(r => r.status === "completed").length}</b></div></div>
  ${h.balance > 0 ? `<button class="go wide" data-act="pay" data-id="${id}" data-bal="${h.balance}" data-name="${esc(h.name)}">${L("रक्कम जमा करा", "Collect money")}</button>` : ""}
  <h2 class="sec2">${L("भेटी", "Visits")}</h2>${h.rows.map(hline).join("") || EMPTY(L("अजून भेटी नाहीत.", "No visits yet."))}
  <h2 class="sec2">${L("जमा / उधार नोंदी", "Payments / credit entries")}</h2>${h.payments.map(p => p.kind === "debit" ? `<div class="ln"><span>${esc(p.when)}${L(", उधार नोंद", ", credit entry")}${p.note ? " — " + esc(p.note) : ""}</span><b class="red">+${rs(p.amount)}</b>${delBtn(p)}</div>` : `<div class="ln"><span>${esc(p.when)}, ${p.method === "upi" ? "UPI" : L("रोख", "Cash")}${p.settlement ? L(" (उधार वसुली)", " (credit collected)") : ""}</span><b>${rs(p.amount)}</b>${delBtn(p)}</div>`).join("") || EMPTY(L("अजून काही नाही.", "Nothing yet."))}
  <div class="row"><button class="ghost" data-act="close">${L("बंद करा", "Close")}</button></div>`);
}
function payDialog(id, bal, name) {
  method = "cash";
  const d = modal(`<h3>${L("रक्कम जमा —", "Collect money —")} ${esc(name)}</h3><p class="sub">${L("उधार बाकी:", "Credit due:")} <b>${rs(bal)}</b></p><label>${L("मिळालेली रक्कम (₹)", "Amount received (₹)")}<input id="amt" type="number" inputmode="numeric" min="1" max="${bal}" value="${bal}"></label><div class="seg" id="mseg">${mseg()}</div><p class="err"></p>
  <div class="row"><button class="ghost" data-act="close">${L("मागे", "Back")}</button><button class="go" id="pgo">${ico.check} ${L("जमा करा", "Save payment")}</button></div>`);
  $("#pgo", d).onclick = async () => { try { await api(`/barber/customers/${id}/payment`, "POST", { amount: +$("#amt", d).value || 0, method }); d.close(); toast(L("रक्कम जमा झाली", "Payment saved")); refresh(); } catch (x) { $(".err", d).textContent = x.message; } };
}

/* ---------- barber: services & prices ---------- */
function servicesView() {
  layout(`<h2 class="hi"><span class="gname">${L("सेवा व पेमेंट QR", "Services & payment QR")}</span></h2><p class="lead">${L("सेवांची किंमत व वेळ ठरवा आणि ग्राहकांना पैसे देण्यासाठी तुमचा QR जोडा.", "Set service prices and times, and add your QR so customers can pay.")}</p><div id="stats" class="stats two"></div>`,
    `<div id="qrbox"></div><div class="sechead"><h2 class="sec">${L("सेवा", "Services")}</h2><button class="primary" data-act="svAdd">${ico.plus} ${L("नवीन सेवा", "New service")}</button></div><div id="svcs">${SKEL}</div>`, nav(BNAV));
  poll(loadServices);
}
async function loadServices() {
  svcs = await api("/barber/services");
  paintQR(await api("/barber/qr/info"));
  stats([[svcs.filter(s => s.is_active).length, L("चालू सेवा", "Services on"), "", "emerald"], [svcs.filter(s => !s.is_active).length, L("बंद / किंमत बाकी", "Off / no price"), "", "amber"]]);
  put($("#svcs"), svcs.map((s, i) => `<article data-k="s${s.id}" style="--c:${PAL[i % 6]}" class="card svcard ${s.is_active ? "" : "dim"}"><div class="top"><div><h3>${esc(s.name)}</h3><div class="meta"><span class="price">${s.price ? rs(s.price) : L("किंमत ठरवा", "Set a price")}</span><span>${mins(s.duration_min)}</span></div></div><button class="sw dark" role="switch" aria-checked="${s.is_active}" aria-label="${L("सेवा चालू/बंद", "Service on/off")}" data-act="svToggle" data-id="${s.id}" data-on="${s.is_active ? 0 : 1}"></button></div>
  <div class="acts"><button class="ghost mini" data-act="svEdit" data-id="${s.id}">${L("बदल करा", "Edit")}</button><button class="ghost mini danger" data-act="svDel" data-id="${s.id}">${L("हटवा", "Delete")}</button></div></article>`).join("") || EMPTY(L("अजून सेवा नाहीत.", "No services yet.")));
}

/* ---------- barber: payment QR (JPG / PNG / one-page PDF) + UPI id ---------- */
function paintQR(q) {
  const el = $("#qrbox"); if (!el) return; barberQR = q;
  const set = q.has_qr || q.upi_id;
  el.innerHTML = `<article class="card qrcard"><div class="top"><h3>${L("पेमेंट QR (PhonePe / GPay / Paytm)", "Payment QR (PhonePe / GPay / Paytm)")}</h3><span class="chip ${set ? "ok" : "warn"}">${set ? L("जोडला आहे", "Added") : L("जोडलेला नाही", "Not added")}</span></div>
  ${q.has_qr ? `<img class="qrprev" src="/api/barber/qr?v=${q.updated}" alt="${L("पेमेंट QR", "Payment QR")}">` : `<p class="sub">${L("तुमचा PhonePe / GPay / Paytm चा QR (JPG, PNG किंवा १ पानी PDF) जोडा. ग्राहक त्यावरून थेट त्यांच्या UPI ॲपमध्ये पैसे देऊ शकतील.", "Add your PhonePe / GPay / Paytm QR (JPG, PNG or one-page PDF). Customers can then pay straight from their UPI app.")}</p>`}
  ${q.upi_id ? `<div class="code">UPI ID: <b>${esc(q.upi_id)}</b>${q.upi_name ? `<br><small>${esc(q.upi_name)}</small>` : ""}</div>` : q.has_qr ? `<p class="hint">${L("QR मधून UPI ID वाचता आला नाही.", "The UPI ID could not be read from the QR. Tap")} "${L("UPI ID टाका", "Add UPI ID")}" ${L("दाबून तो स्वतः टाका, म्हणजे ग्राहकाचे UPI ॲप थेट उघडेल.", "and type it, so the customer's UPI app opens directly.")}</p>` : ""}
  <div class="acts three"><button class="gold mini" data-act="qrPick">${ico.qr} ${q.has_qr ? L("QR बदला", "Change QR") : L("QR जोडा", "Add QR")}</button><button class="ghost mini" data-act="upiEdit">UPI ID ${q.upi_id ? L("बदला", "Change") : L("टाका", "Add")}</button>${set ? `<button class="ghost mini danger" data-act="qrDel">${L("हटवा", "Delete")}</button>` : ""}</div>
  <input type="file" id="qrfile" accept="image/jpeg,image/png,application/pdf" hidden></article>`;
  $("#qrfile").onchange = e => uploadQR(e.target.files[0]);
}
const fileB64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = () => no(new Error(L("फाईल वाचता आली नाही", "Could not read the file"))); r.readAsDataURL(f); });
function shrink(f) {  // photos are downsized in the browser so uploads stay small and fast
  return new Promise((ok, no) => {
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => { const k = Math.min(1, 1400 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", .9).split(",")[1]); };
    img.onerror = () => no(new Error(L("फोटो वाचता आला नाही, JPG किंवा PNG निवडा", "Could not read the photo, choose a JPG or PNG")));
    img.src = url;
  });
}
async function uploadQR(f) {
  if (!f) return;
  if (f.size > 15e6 || (f.type === "application/pdf" && f.size > 4e6)) return toast(L("फाईल खूप मोठी आहे (PDF ४ MB पेक्षा लहान असावी)", "File too large (a PDF must be under 4 MB)"), true);
  await run(async () => {
    const data = f.type === "application/pdf" ? await fileB64(f) : await shrink(f);
    const r = await api("/barber/qr", "POST", { filename: f.name, data });
    toast(r.decoded ? L("QR जोडला, UPI ID: ", "QR added, UPI ID: ") + r.upi_id : r.upi_id ? L("QR बदलला (UPI ID तोच ठेवला)", "QR changed (UPI ID kept)") : L("QR जोडला. UPI ID वाचता आला नाही, तो स्वतः टाका", "QR added. The UPI ID could not be read, please type it"));
    refresh();
  });
}

/* ---------- customer pays by UPI, then tells the barber; barber confirms ---------- */
const UPI_APPS = [["phonepe://pay", "PhonePe"], ["tez://upi/pay", "Google Pay"], ["paytmmp://pay", "Paytm"]];
const upiUrl = (scheme, i, amt) => `${scheme}?pa=${encodeURIComponent(i.upi_id)}&pn=${encodeURIComponent(i.upi_name || i.name || "Raj Faded Studio")}&am=${(+amt || 0).toFixed(2)}&cu=INR&tn=${encodeURIComponent("Raj Faded Studio")}`;
async function custPay(bid, name, due) {
  const [d, i] = await sheet(() => api(`/barbers/${bid}/pay-info`)), phone = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
  d.innerHTML = (`<h3>${L("पैसे भरा —", "Pay —")} ${esc(name)}</h3><p class="sub">${L("बाकी रक्कम:", "Amount due:")} <b>${rs(due)}</b></p>
  <label>${L("किती रक्कम भरणार (₹)", "Amount to pay (₹)")}<input id="pamt" type="number" inputmode="numeric" min="1" max="${due}" value="${due}"></label>
  <div id="upilinks" class="upigrid"></div>
  ${i.has_qr ? `<p class="hint" style="text-align:center">${L("किंवा दुसऱ्या फोनवरून हा QR स्कॅन करा", "Or scan this QR from another phone")}</p><img class="qrbig" src="/api/barbers/${bid}/qr?v=${i.updated}" alt="${L("पेमेंट QR", "Payment QR")}">` : ""}
  ${!i.upi_id && !i.has_qr ? `<p class="empty">${L("या न्हाव्याने अजून पेमेंट QR जोडलेला नाही. रोख द्या किंवा त्यांच्याशी बोला.", "This barber has not added a payment QR yet. Pay cash or talk to them.")}</p>` : ""}
  <h2 class="sec2">${L("पैसे भरल्यानंतर", "After paying")}</h2><p class="sub">${L("UPI ॲपमध्ये पैसे गेल्यावर खाली कळवा. न्हावी तपासून पुष्टी देतील आणि तुम्हाला पावती मिळेल.", "Once the money has left your UPI app, tell us below. The barber will check, confirm and send you a receipt.")}</p>
  <label>${L("UTR / व्यवहार क्रमांक (ऐच्छिक)", "UTR / transaction number (optional)")}<input id="putr" maxlength="30" autocapitalize="characters" placeholder="${L("उदा. 412345678901", "e.g. 412345678901")}"></label><p class="err"></p>
  <div class="row"><button class="ghost" data-act="close">${L("मागे", "Back")}</button><button class="primary" id="pgo2">${L("मी पैसे दिले", "I have paid")}</button></div>`);
  const amt = $("#pamt", d);
  const paint = () => {
    const a = Math.max(1, Math.min(due, +amt.value || 0));
    $("#upilinks", d).innerHTML = i.upi_id ? (phone ? `<a class="gold" href="${upiUrl("upi://pay", i, a)}">${ico.qr} ${rs(a)} ${L("UPI ॲपने द्या", "pay with UPI app")}</a>${UPI_APPS.map(([sc, l]) => `<a class="ghost mini" href="${upiUrl(sc, i, a)}">${l}</a>`).join("")}` : `<p class="hint" style="grid-column:1/-1">${L("UPI ॲप थेट उघडण्यासाठी हे पान मोबाईलवर उघडा किंवा खालील QR स्कॅन करा.", "To open a UPI app directly, open this page on a phone, or scan the QR below.")}</p>`) + `<button type="button" class="ghost mini" style="grid-column:1/-1" data-act="copy" data-v="${esc(i.upi_id)}">${L("UPI ID कॉपी करा:", "Copy UPI ID:")} ${esc(i.upi_id)}</button>` : "";
  };
  amt.oninput = paint; paint();
  $("#pgo2", d).onclick = async () => {
    try { await api("/pay/claim", "POST", { barber_id: +bid, amount: +amt.value || 0, utr: $("#putr", d).value.trim() || null }); d.close(); toast(L("कळवले! न्हावी तपासून पुष्टी देतील, तुम्हाला सूचना मिळेल", "Sent! The barber will check and confirm, and you will be notified")); refresh(); }
    catch (x) { $(".err", d).textContent = x.message; }
  };
}
const claimCard = c => `<article data-k="c${c.id}" class="card"><div class="top"><div class="id"><span class="av" style="${avs(c.customer)}">${ini(c.customer)}</span><div><h3>${esc(c.customer)}</h3><p class="sub">${esc(c.when)}</p></div></div><b class="amt">${rs(c.amount)}</b></div>
  <p class="lines">${L("ग्राहकाने UPI ने भरल्याचे कळवले", "Customer says they paid by UPI")}${c.utr ? " — UTR: " + esc(c.utr) : ""}${L(". तुमच्या UPI ॲपमध्ये रक्कम आल्याची खात्री करा.", ". Make sure the money is in your UPI app.")}</p>
  <div class="row"><button class="go" data-act="cconfirm" data-id="${c.id}">${ico.check} ${L("मिळाले", "Received")}</button><button class="ghost danger" data-act="creject" data-id="${c.id}">${L("मिळाले नाही", "Not received")}</button></div></article>`;
const claimRow = x => `<article class="card"><div class="top"><div><h3>${esc(x.barber)}</h3><p class="sub">${esc(x.when)}${x.utr ? " — UTR " + esc(x.utr) : ""}</p>${x.status === "confirmed" ? `<p class="sub">${L("पावती क्र.", "Receipt no.")} ${esc(x.receipt)}</p>` : ""}</div><div class="chips"><b class="amt">${rs(x.amount)}</b>${x.status === "confirmed" ? `<span class="chip ok">${L("पुष्टी झाली ✓", "Confirmed ✓")}</span>` : x.status === "pending" ? `<span class="chip warn">${L("पडताळणी बाकी", "Being checked")}</span>` : `<span class="chip off">${L("मिळाले नाही", "Not received")}</span>`}</div></div></article>`;

/* ---------- barber: udhari ledger (customer-wise) ---------- */
let ufilter = "owe";
function udhariView() {
  layout(`<h2 class="hi"><span class="gname">${L("उधार खाते", "Credit ledger")}</span></h2><p class="lead">${L("कोणाकडे किती रक्कम बाकी आहे ते ग्राहकानुसार येथे दिसते.", "See how much each customer owes.")}</p><div id="stats" class="stats two"></div>`,
    `<div class="tabs" id="uf"></div><div id="ud" style="margin-top:6px">${SKEL}</div>`, nav(BNAV));
  poll(loadUdhari);
}
async function loadUdhari() {
  const d = await api("/barber/udhari");
  stats([[d.total, L("एकूण उधार बाकी", "Total credit due"), "₹", "rose"], [d.count, L("उधार असलेले ग्राहक", "Customers with credit"), "", "amber"]]);
  patch($("#uf"), [["owe", L("उधार असलेले", "With credit")], ["all", L("सर्व ग्राहक", "All customers")]].map(([k, l]) => `<button class="${ufilter === k ? "on" : ""}" data-act="ufilter" data-f="${k}">${l}</button>`).join(""));
  const rows = d.customers.filter(c => ufilter === "all" || c.balance > 0);
  put($("#ud"), rows.map(c => `<article data-k="u${c.id}" data-v="${c.balance}" class="card ${c.balance > 0 ? "owe" : ""}"><div class="top"><div class="id"><span class="av" style="${avs(c.name)}">${ini(c.name)}</span><div><h3>${esc(c.name)}</h3><p class="sub">${esc(c.mobile || "")}</p>${c.last ? `<p class="sub">${L("शेवटची भेट:", "Last visit:")} ${esc(c.last)}</p>` : ""}</div></div><div class="owed">${c.balance > 0 ? `<b class="due">${rs(c.balance)}</b><small>${L("बाकी", "due")}</small>` : `<span class="chip ok">${L("बाकी नाही", "Nothing due")}</span>`}</div></div>
  <div class="acts three"><button class="ghost mini" data-act="custHist" data-id="${c.id}">${L("इतिहास", "History")}</button>${c.balance > 0 ? `<button class="go mini" data-act="pay" data-id="${c.id}" data-bal="${c.balance}" data-name="${esc(c.name)}">${L("रक्कम जमा", "Collect money")}</button>` : ""}<button class="ghost mini" data-act="udhariAdd" data-id="${c.id}" data-name="${esc(c.name)}">${L("उधार जोडा", "Add credit")}</button></div></article>`).join("") || EMPTY(ufilter === "owe" ? L("कोणाकडेही उधार बाकी नाही.", "Nobody owes anything.") : L("अजून ग्राहक नाहीत.", "No customers yet.")));
}

/* ---------- barber: history & tracking ---------- */
function historyView() {
  layout(`<h2 class="hi"><span class="gname">${L("इतिहास व हिशोब", "History & accounts")}</span></h2><p class="lead">${L("किती ग्राहक झाले, किती पैसे मिळाले आणि किती उधार आहे.", "Customers served, money received and credit due.")}</p><div id="stats" class="stats four"></div>`,
    `<div class="tabs" id="rng"></div><div id="hist" style="margin-top:6px">${SKEL}</div>`, nav(BNAV));
  poll(loadHistory);
}
async function loadHistory() {
  const d = await api("/barber/history?range=" + hrange), s = d.summary;
  patch($("#rng"), [["today", L("आज", "Today")], ["week", L("७ दिवस", "7 days")], ["all", L("सर्व", "All")]].map(([k, l]) => `<button class="${hrange === k ? "on" : ""}" data-act="range" data-r="${k}">${l}</button>`).join(""));
  stats([[s.done, L("पूर्ण झालेले", "Completed"), "", "violet"], [s.billed, L("एकूण बिल", "Total billed"), "₹", "sky"], [s.collected, L("जमा", "Collected"), "₹", "emerald"], [s.outstanding, L("एकूण उधार", "Total credit"), "₹", "rose"]]);
  put($("#hist"), (s.avg_min ? `<div class="meta"><span>${L("सरासरी लागलेला वेळ", "Average time taken")} ${mins(s.avg_min)}</span></div>` : "") + d.rows.map(a => `<article class="card"><div class="top"><div class="id"><span class="av" style="${avs(a.customer)}">${ini(a.customer)}</span><div><h3>${esc(a.customer)}</h3><p class="sub">${esc(a.when)}</p></div></div>${statusChip(a)}</div><p class="lines">${esc(a.items.join(", "))}</p>${a.status !== "completed" ? `<p class="sub">${L("कारण:", "Reason:")} ${esc(a.reason || "—")}</p>` : `<div class="meta"><span>${rs(a.total)}</span><span>${L("भरले", "Paid")} ${rs(a.paid)}</span>${a.taken ? `<span>${L("लागला", "Took")} ${mins(a.taken)}</span>` : ""}<span>${L("अंदाजे", "Approx.")} ${mins(a.duration)}</span></div>${fixBtn(a)}`}</article>`).join("") || EMPTY(L("या कालावधीत काहीही नाही.", "Nothing in this period.")));
}

/* ---------- customer: home + booking ---------- */
function customerView() {
  layout(`<h2 class="hi">${L("नमस्कार,", "Hello,")}<br><span class="gname">${esc(me.name)}</span></h2><p class="lead">${L("तुमच्या आवडत्या न्हाव्याकडे सेवा निवडा आणि रांगेत सामील व्हा किंवा वेळ आरक्षित करा.", "Choose services with your favourite barber, then join the queue or reserve a time.")}</p><div id="pushbar"></div><div id="mine"></div><div id="stats" class="stats two"></div>`,
    `<h2 class="sec">${L("न्हावी निवडा", "Choose a barber")}</h2><div id="barbers">${SKEL}</div>`, nav(CNAV));
  pushBanner();
  poll(async () => {
    const [m, b] = await Promise.all([api("/my/appointments"), api("/barbers")]);
    if (!$("#mine")) return;
    stats([[b.filter(x => x.is_available).length, L("उपलब्ध न्हावी", "Barbers available"), "", "emerald"], [b.reduce((s, x) => s + x.queue, 0), L("रांगेत एकूण", "In queues"), "", "amber"]]);
    if (me.approved === false) Object.assign(me, await api("/me"));
    put($("#mine"), (me.approved === false ? `<article data-k="wait" class="card"><h3>${L("मंजुरी बाकी आहे", "Waiting for approval")}</h3><p class="sub">${L("न्हावी तुमचे खाते मंजूर करताच बुकिंग करता येईल. दुकानात असाल तर त्यांना सांगा.", "You can book as soon as your barber approves your account. If you are at the shop, tell them.")}</p></article>` : "") + m.map(mineCard).join(""));
    const has = m.length > 0;
    shops = b;
    const q = quickest(b); b.forEach(x => { x.quick = x.id === q; });
    if (bk && $("#bk[open] .sum")) paintBook();  // an open booking sheet follows the queue too
    put($("#barbers"), (has ? `<p class="hint">${L("नवीन बुकिंगसाठी आधी सध्याची भेट रद्द करा.", "Cancel your current booking before making a new one.")}</p>` : "") + (b.map(x => bcard(x, has)).join("") || EMPTY(L("तुमच्या न्हाव्याचा QR फोनच्या कॅमेऱ्याने स्कॅन करा, म्हणजे ते येथे दिसतील.", "Scan your barber's QR with your phone camera and they will appear here."))));
  });
}
const mineCard = a => (byId[a.id] = a).status === "in_progress" ? `<article data-k="a${a.id}" data-v="run" class="card mine run"><div class="qring">${ico.today}</div><div class="mt"><p class="k">${L(`${esc(a.barber)} यांच्याकडे`, `With ${esc(a.barber)}`)}</p><p class="big">${L("तुमची सेवा सुरू आहे", "Your service is in progress")}</p><p class="k">${esc(a.items.join(", "))}</p><div class="meta dk"><span>${rs(a.total)}</span><span>${L("अंदाजे", "Approx.")} ${mins(a.duration)}</span><span>${L("सुरू होऊन", "Running for")} <b class="tmr" data-s="${a.elapsed}" data-t="${Date.now()}">${fmtClock(a.elapsed)}</b></span></div></div></article>` : `<article data-k="a${a.id}" data-v="${a.ahead}|${a.date}|${a.time}" class="card mine ${a.kind === "queue" && a.ahead === 0 ? "next" : ""}"><div class="qring">${a.kind === "queue" && a.ahead ? `<b data-tick>${a.ahead}</b>` : a.kind === "queue" ? ico.check : ico.today}</div><div class="mt"><p class="k">${L(`${esc(a.barber)} यांच्याकडे तुमची भेट`, `Your visit with ${esc(a.barber)}`)}</p><p class="big" aria-live="polite">${a.kind === "queue" ? (a.ahead === 0 ? L("तुम्ही पुढचे आहात", "You are next") : L(`तुमच्या आधी ${a.ahead} जण`, `${a.ahead} ${a.ahead === 1 ? "person" : "people"} before you`)) : fmtT(a.time) + "<br><span class='k'>" + fmtD(a.date) + "</span>"}</p>${a.kind === "queue" && (a.serving || a.ahead_reserved) ? `<p class="k">${[a.serving && L("१ ची सेवा सुरू", "1 being served"), a.ahead_queue && L(`रांगेत ${a.ahead_queue}`, `${a.ahead_queue} in the queue`), a.ahead_reserved && L(`आरक्षित वेळ ${a.ahead_reserved}`, `${a.ahead_reserved} with a reserved time`)].filter(Boolean).join(" · ")}</p>` : ""}<p class="k">${esc(a.items.join(", "))}</p>
  ${a.late ? `<p class="k late">${L("सध्याच्या सेवेला थोडा जास्त वेळ लागत आहे. खुर्ची मोकळी होताच आम्ही कळवू. गैरसोयीबद्दल क्षमस्व.", "The current service is taking some more time. We will tell you as soon as the slot is free. Sorry for the inconvenience.")}</p>` : ""}${a.priority ? `<p class="k"><b>${L("तुम्हाला पहिले प्राधान्य आहे", "You have first priority")}</b></p>` : a.missed ? `<p class="k"><b>${L("दुकान बंद आहे. उघडताच तुम्हाला पहिले प्राधान्य मिळेल.", "The shop is closed. You get first priority when it opens.")}</b></p>` : ""}<div class="meta dk"><span>${rs(a.total)}</span><span>${mins(a.duration)}</span>${a.kind === "queue" && a.wait ? `<span>${L("अंदाजे प्रतीक्षा", "Estimated wait")} ${mins(a.wait)}</span>` : ""}${a.delay >= 5 ? `<span>${L("अंदाजे", "Approx.")} ${fmtT(a.eta)} (${a.delay} ${L("मि. उशीर)", "min late)")}</span>` : ""}</div>${a.kind === "slot" ? `<p class="k">${L("ठरलेल्या वेळेनंतर १५ मिनिटांत सेवा सुरू न झाल्यास भेट कालबाह्य होईल.", "The booking expires if the service does not start within 15 minutes of its time.")}</p>` : ""}<div class="mrow"><button class="light mini" data-act="myresch" data-id="${a.id}">${L("वेळ बदला", "Change time")}</button><button class="light mini" data-act="cancel" data-id="${a.id}">${L("भेट रद्द करा", "Cancel booking")}</button>${a.kind === "slot" ? `<button class="light mini" data-act="preq" data-id="${a.id}">${L("लवकर यायचे आहे?", "Want to come earlier?")}</button>` : ""}</div></div></article>`;
const aheadText = n => n ? L(`तुमच्या आधी ${n} जण`, `${n} ${n === 1 ? "person" : "people"} before you`) : L("कोणीही नाही, लगेच नंबर", "Nobody ahead of you");
const aheadParts = x => [x.serving && L("१ ची सेवा सुरू", "1 being served"), x.ahead_queue && L(`रांगेत ${x.ahead_queue}`, `${x.ahead_queue} in the queue`), x.ahead_reserved && L(`आरक्षित वेळ ${x.ahead_reserved}`, `${x.ahead_reserved} with a reserved time`)].filter(Boolean).join(", ");
// the barber where a new customer would be served soonest (only worth saying when there is a choice)
const quickest = list => { const open = list.filter(x => x.is_available && x.services), w = open.map(x => x.wait); return open.length > 1 && Math.min(...w) < Math.max(...w) ? open.find(x => x.wait === Math.min(...w)).id : null; };
function aheadBox(x) {
  if (!x.is_available) return x.ahead_queue + x.ahead_reserved ? `<p class="hint">${L(`आजची बुकिंग: ${x.ahead_queue + x.ahead_reserved}`, `Bookings today: ${x.ahead_queue + x.ahead_reserved}`)}</p>` : "";
  return `<div class="ahead"><b data-tick>${x.ahead}</b><div><p>${aheadText(x.ahead)}</p><small>${[aheadParts(x), x.wait && L("अंदाजे प्रतीक्षा ", "about ") + mins(x.wait) + L("", " wait")].filter(Boolean).join(" · ")}</small></div>${x.quick ? `<span class="chip ok">${L("सर्वात लवकर", "Soonest")}</span>` : ""}</div>`;
}
const bcard = (x, has) => `<article data-k="b${x.id}" data-v="${x.is_available}|${x.shop_open}|${x.ahead}" class="card"><div class="top"><div class="id"><span class="av" style="${avs(x.name)}">${ini(x.name)}<i class="dot ${x.is_available ? "on" : ""}"></i></span><div><h3>${esc(x.name)}</h3><p class="sub">${x.shop_open ? L("दुकान उघडे", "Shop open") : L("दुकान बंद", "Shop closed")} · ${fmtT(x.open_time)} ${L("ते", "to")} ${fmtT(x.close_time)}</p>${x.lunch_start ? `<p class="sub">${x.on_lunch ? L("सध्या जेवणाची वेळ", "At lunch now") : L("जेवण", "Lunch")}: ${fmtT(x.lunch_start)} – ${fmtT(x.lunch_end)}</p>` : ""}</div></div><span class="chip ${x.is_available ? "ok live" : "off"}">${x.is_available ? L("उपलब्ध", "Available") : L("अनुपलब्ध", "Unavailable")}</span></div>
  ${aheadBox(x)}${offText(x) ? `<p class="hint">${offText(x)}</p>` : ""}${x.today_note ? `<p class="hint">${esc(x.today_note)}${L(". पुढच्या दिवसाची वेळ आरक्षित करता येईल.", ". You can reserve a time on a later day.")}</p>` : ""}<div class="row"><button class="gold" data-act="book" data-id="${x.id}" data-name="${esc(x.name)}" ${!has && x.services ? "" : "disabled"}>${L("सेवा निवडा व बुक करा", "Choose services & book")}</button></div>${x.services ? "" : `<p class="hint">${L("या न्हाव्याने अजून सेवा ठरवलेल्या नाहीत.", "This barber has not set up services yet.")}</p>`}</article>`;

async function openBook(d) {
  const [dlg, list] = await sheet(() => api(`/barbers/${d.id}/services`), "bk");
  if (!dlg.open) return;
  const canQueue = !!shops.find(x => x.id === +d.id)?.is_available;
  bk = { id: +d.id, name: d.name, list, sel: new Set(), canQueue, mode: canQueue ? "queue" : "slot", date: null, time: null, dates: [], slots: null };
  dlg.innerHTML = ""; paintBook();
}
const bkTot = () => { const s = bk.list.filter(x => bk.sel.has(x.id)); return { n: s.length, price: s.reduce((a, x) => a + x.price, 0), dur: s.reduce((a, x) => a + x.duration_min, 0) }; };
function paintBook() {
  const d = $("#bk"); if (!d) return;
  const t = bkTot(), st = d.scrollTop, slotMode = bk.mode === "slot";
  patch(d, `<h3>${esc(bk.name)} ${L("— बुकिंग", "— booking")}</h3><p class="sub" style="margin:4px 0 10px">${L("सेवा निवडा (एकापेक्षा जास्त चालतील)", "Choose services (you can pick more than one)")}</p>
  <div class="svlist">${bk.list.map((s, i) => `<button type="button" style="--c:${PAL[i % 6]}" class="svc ${bk.sel.has(s.id) ? "on" : ""}" data-act="svc" data-id="${s.id}"><span class="tick">${ico.check}</span><span class="nm">${esc(s.name)}<small>${mins(s.duration_min)}</small></span><b>${rs(s.price)}</b></button>`).join("") || EMPTY(L("सेवा उपलब्ध नाहीत.", "No services available."))}</div>
  <div class="sum"><div><small>${L("एकूण किंमत", "Total price")}</small><b>${rs(t.price)}</b></div><div><small>${L("लागणारा वेळ", "Time needed")}</small><b>${t.dur ? mins(t.dur) : "—"}</b></div></div>
  <div class="seg"><button type="button" class="${slotMode ? "" : "on"}" data-act="bmode" data-mode="queue" ${bk.canQueue ? "" : "disabled"}>${L("रांगेत सामील व्हा", "Join the queue")}</button><button type="button" class="${slotMode ? "on" : ""}" data-act="bmode" data-mode="slot">${L("वेळ आरक्षित करा", "Reserve a time")}</button></div>
  ${slotMode ? (t.n ? (bk.slots ? dateChips(bk.dates, bk.date, "bdate") + slotsOrNote(bk.slots, bk.time, "bpick", bk.note, bk.date) : `<div class="card skel"></div>`) : `<p class="hint">${L("आधी सेवा निवडा, म्हणजे योग्य वेळा दिसतील.", "Choose services first to see suitable times.")}</p>`) : ""}
  ${bkAhead()}<p class="err"></p><div class="row"><button class="ghost" data-act="close">${L("मागे", "Back")}</button><button class="gold" data-act="bgo" ${t.n && (!slotMode || bk.time) ? "" : "disabled"}>${slotMode ? L("वेळ आरक्षित करा", "Reserve a time") : L("रांगेत सामील व्हा", "Join the queue")}</button></div>`);
  d.scrollTop = st;
}
function bkAhead() {
  const x = shops.find(s => s.id === bk.id);
  if (bk.mode === "queue") return x && x.is_available ? `<div class="ahead"><b data-tick>${x.ahead}</b><div><p>${aheadText(x.ahead)}</p><small>${[aheadParts(x), x.wait && L("अंदाजे प्रतीक्षा ", "about ") + mins(x.wait) + L("", " wait")].filter(Boolean).join(" · ")}</small></div></div>` : "";
  const t = bk.time && bk.slots?.find(s => s.time === bk.time);
  return t ? `<div class="ahead"><b data-tick>${t.ahead}</b><div><p>${t.ahead ? L(`${fmtT(t.time)} च्या आधी ${t.ahead} बुकिंग`, `${t.ahead} ${t.ahead === 1 ? "booking" : "bookings"} before ${fmtT(t.time)}`) : L("या वेळेआधी कोणतीही बुकिंग नाही", "No bookings before this time")}</p><small>${L("त्या दिवशी", "On that day")}</small></div></div>` : "";
}
async function loadBkSlots(date) {
  const t = bkTot(); if (!t.n) return paintBook();
  bk.slots = null; paintBook();
  const r = await api(`/slots?barber_id=${bk.id}&duration=${t.dur}${date ? "&date=" + date : ""}`);
  Object.assign(bk, { dates: r.dates, date: r.date, slots: r.slots, note: r.note, time: null }); paintBook();
}

/* ---------- customer: history ---------- */
function custHistoryView() {
  layout(`<h2 class="hi"><span class="gname">${L("माझा इतिहास", "My history")}</span></h2><p class="lead">${L("तुमच्या सर्व भेटी, खर्च आणि बाकी रक्कम येथे दिसते.", "All your visits, spending and amounts due.")}</p><div id="stats" class="stats"></div>`, `<div id="credits"></div><div id="claims"></div><div id="hist">${SKEL}</div>`, nav(CNAV));
  poll(async () => {
    const [d, cl] = await Promise.all([api("/my/history"), api("/my/claims")]), s = d.summary;
    stats([[s.done, L("पूर्ण भेटी", "Visits done"), "", "violet"], [s.spent, L("एकूण खर्च", "Total spent"), "₹", "sky"], [s.due, L("बाकी उधार", "Credit due"), "₹", "rose"]]);
    put($("#credits"), d.credits.map(c => `<article class="card owe"><div class="top"><div><h3>${esc(c.barber)}</h3><p class="sub">${L("यांचे तुमच्याकडे बाकी", "you owe them")}</p></div><b class="due">${rs(c.due)}</b></div>${c.pending ? `<p class="hint">${L("पडताळणी बाकी:", "Being checked:")} ${rs(c.pending)}</p>` : ""}<div class="row"><button class="gold" data-act="payUpi" data-bid="${c.barber_id}" data-name="${esc(c.barber)}" data-due="${c.due - c.pending}" ${c.due - c.pending > 0 ? "" : "disabled"}>${ico.qr} ${L("UPI ने पैसे भरा", "Pay by UPI")}</button></div></article>`).join(""));
    put($("#claims"), cl.length ? `<h2 class="sec">${L("माझे पेमेंट", "My payments")}</h2>${cl.map(claimRow).join("")}` : "");
    put($("#hist"), (d.rows.length ? `<h2 class="sec">${L("भेटी", "Visits")}</h2>` : "") + (d.rows.map(a => `<article class="card"><div class="top"><div><h3>${esc(a.barber)}</h3><p class="sub">${esc(a.when)}</p></div>${statusChip(a)}</div><p class="lines">${esc(a.items.join(", "))}</p>${a.status !== "completed" ? `<p class="sub">${L("कारण:", "Reason:")} ${esc(a.reason || L("तुम्ही रद्द केली", "You cancelled"))}</p>` : `<div class="meta"><span>${rs(a.total)}</span><span>${L("भरले", "Paid")} ${rs(a.paid)}</span>${a.taken ? `<span>${L("लागला", "Took")} ${mins(a.taken)}</span>` : ""}</div>`}</article>`).join("") || EMPTY(L("अजून कोणतीही भेट नाही.", "No visits yet."))));
  });
}

/* ---------- actions ---------- */
const acts = {
  siteDel: (d, b) => b.closest(".srow").remove(),
  approve: (d, b) => run(async () => { await api(`/barber/customers/${d.id}/approve`, "POST", {}); toast(L("खाते मंजूर केले", "Account approved")); await leave(b); refresh(); }),
  reject: (d, b) => { if (confirm(L(`${d.name} यांचे खाते नाकारून हटवायचे का?`, `Reject and delete the account of ${d.name}?`))) run(async () => { await api(`/barber/customers/${d.id}/reject`, "POST", {}); await leave(b); refresh(); }); },
  actCode: d => run(async () => { const r = await api(`/barber/customers/${d.id}/code`, "POST", {}); modal(`<h3>${L("सक्रियता कोड", "Activation code")}</h3><p class="sub">${L(`${esc(r.name)} समोर असतानाच हा कोड द्या. त्यांनी तुमचा QR स्कॅन करून नोंदणी करताना तो टाकावा.`, `Give this code to ${esc(r.name)} only in person. They scan your QR and enter it while registering.`)}</p><p class="bigamt">${esc(r.code)}</p><div class="row"><button class="ghost" data-act="close">${L("बंद करा", "Close")}</button></div>`); refresh(); }),
  fixBill: d => ask(L("बिल दुरुस्त करा", "Correct bill"), [{ name: "total", label: L("बिलाची रक्कम (₹)", "Bill amount (₹)"), value: d.total, attrs: "required type=number inputmode=numeric min=0 max=1000000" }, { name: "paid", label: L("मिळालेली रक्कम (₹)", "Amount received (₹)"), value: d.paid, attrs: "required type=number inputmode=numeric min=0 max=1000000" }], L("जतन करा", "Save"), async v => { await api(`/barber/appointments/${d.id}/correct-bill`, "POST", { total: +v.total, paid: +v.paid }); $$("dialog").forEach(x => x.close()); toast(L("बिल दुरुस्त केले", "Bill corrected")); refresh(); }),
  delEntry: d => { if (confirm(L("ही नोंद हटवायची का? ग्राहकाला कळवले जाईल.", "Remove this entry? The customer will be told."))) run(async () => { await api(`/barber/payments/${d.id}`, "DELETE"); $$("dialog").forEach(x => x.close()); toast(L("नोंद हटवली", "Entry removed")); refresh(); }); },
  sitePhone: () => { if ($$(".sphone").length < 4) $("#sphones").insertAdjacentHTML("beforeend", sitePhone("")); },
  siteService: () => $("#ssvs").insertAdjacentHTML("beforeend", siteService({ mr: "", en: "", show: true })),
  lang: () => { document.cookie = `lang=${L("en", "mr")}; path=/; max-age=31536000; SameSite=Lax`; location.reload(); },
  lunch: lunchDialog,
  prepone: d => run(async () => { await api(`/appointments/${d.id}/prepone`, "POST", { date: d.date, time: d.time, reason: L("लवकर वेळ मिळाली", "An earlier time opened up") }); toast(L("भेट आधी घेतली, जुनी वेळ मोकळी झाली, ग्राहकाला कळवले", "Visit moved earlier, old time freed, customer told")); refresh(); }),
  preq: d => run(async () => { await api(`/appointments/${d.id}/prepone-request`, "POST", {}); toast(L("न्हाव्याला कळवले. वेळ मोकळी असेल तर ते भेट आधी घेतील", "Barber told. If a time is free they will take you earlier")); }),
  nRead: d => run(async () => { await api(`/notifications/${d.id}/read`, "POST", {}); await nRefresh(); }),
  nReadAll: () => run(async () => { await api("/notifications/read", "POST", {}); await nRefresh(); }),
  nDel: d => run(async () => { await api(`/notifications/${d.id}`, "DELETE"); await nRefresh(); }),
  nClear: () => { if (confirm(L("सर्व सूचना साफ करायच्या का?", "Clear all notifications?"))) run(async () => { await api("/notifications", "DELETE"); await nRefresh(); }); },
  qrPick: () => $("#qrfile")?.click(),
  joinqr: () => run(async () => { const [d, q] = await sheet(getJoinQR); d.innerHTML = (`<h3>${L("ग्राहक नोंदणी QR", "Customer registration QR")}</h3>${joinHtml(q)}<div class="row"><button class="ghost" data-act="close">${L("बंद करा", "Close")}</button></div>`); }),
  shopOpen: () => run(() => shopCall("open", L("दुकान उघडले", "Shop opened"))),
  shopClose: () => { if (confirm(L("दुकान बंद करायचे का? सुरू असलेली सेवा पूर्ण नोंदवली जाईल.", "Close the shop? The service in progress will be marked complete."))) run(() => shopCall("close", L("दुकान बंद केले", "Shop closed"))); },
  shopOff: () => { if (confirm(L("आज सुट्टी नोंदवायची का? आजच्या बुकिंग असलेल्या ग्राहकांना कळवले जाईल.", "Mark today as a holiday? Customers booked today will be told."))) run(() => shopCall("close", L("आज सुट्टी नोंदवली", "Holiday recorded"))); },
  shopHours: hoursDialog,
  offDays: offDialog,
  dayBack: () => { if (confirm(L("आजची सुट्टी रद्द करायची का? ग्राहक आज बुकिंग करू शकतील.", "Remove today's day off? Customers will be able to book today."))) run(async () => { Object.assign(me, await api("/barber/shop/remove-dayoff", "POST", {})); paintShop(); paintAvail(); toast(L("आजची सुट्टी रद्द केली", "Today's day off removed")); refresh(); }); },
  offRemove: d => { if (confirm(L(`"${d.label}" ही सुट्टी हटवायची का?`, `Remove the day off "${d.label}"?`))) run(async () => { const weekly = (me.weekly_off || []).filter(i => d.kind !== "weekly" || i !== +d.v), dates = (me.holidays || []).filter(x => d.kind !== "date" || x !== d.v); Object.assign(me, await api("/barber/shop/offdays", "PUT", { weekly, dates })); paintShop(); toast(L("सुट्टी हटवली", "Day off removed")); refresh(); }); },
  walkin: d => run(() => walkInDialog(d.time)),
  cEdit: d => { const p = people.find(x => x.id == d.id); ask(L("बदल करा", "Edit"), [F.name(p.name), F.mobile(p.mobile || "")], L("जतन करा", "Save"), async v => { await api(`${d.base}/${d.id}`, "PATCH", v); refresh(); }); },
  cPass: d => ask(L("नवीन पासवर्ड (ग्राहकाला टाकायला द्या)", "New password (let the customer type it)"), [{ name: "password", label: L("नवीन पासवर्ड", "New password"), value: "", attrs: 'required type="password" minlength="6" maxlength="64" autocomplete="new-password"' }], L("जतन करा", "Save"), async v => { await api(`${d.base}/${d.id}`, "PATCH", v); toast(L("पासवर्ड बदलला", "Password changed")); refresh(); }),
  upiEdit: () => ask("UPI ID", [{ name: "upi_id", label: L("UPI ID (उदा. name@ybl)", "UPI ID (e.g. name@ybl)"), value: barberQR?.upi_id || "", attrs: 'required autocapitalize="none" maxlength="100"' }, { name: "upi_name", label: L("नाव (ऐच्छिक)", "Name (optional)"), value: barberQR?.upi_name || "", attrs: 'maxlength="80"' }], L("जतन करा", "Save"), async v => { await api("/barber/upi", "PUT", { upi_id: v.upi_id, upi_name: v.upi_name || null }); toast(L("UPI ID जतन केला", "UPI ID saved")); refresh(); }),
  qrDel: () => { if (confirm(L("पेमेंट QR व UPI ID हटवायचे का?", "Delete the payment QR and UPI ID?"))) run(async () => { await api("/barber/qr", "DELETE"); refresh(); }); },
  showqr: () => run(async () => {
    const q = await api("/barber/qr/info"); if (!q.has_qr) return toast(L("आधी 'सेवा' पानावर पेमेंट QR जोडा", "First add a payment QR on the Services page"), true);
    const amt = $("dialog[open]")?._paid || 0;
    modal(`<h3>${L("पेमेंट QR", "Payment QR")}</h3>${amt ? `<p class="bigamt">${rs(amt)}</p>` : ""}<img class="qrbig" src="/api/barber/qr?v=${q.updated}" alt="${L("पेमेंट QR", "Payment QR")}">${q.upi_id ? `<p class="sub" style="text-align:center">UPI ID: ${esc(q.upi_id)}</p>` : ""}<div class="row"><button class="ghost" data-act="close">${L("बंद करा", "Close")}</button></div>`);
  }),
  payUpi: d => run(() => custPay(d.bid, d.name, +d.due)),
  cconfirm: (d, b) => run(async () => { const r = await api(`/barber/claims/${d.id}/confirm`, "POST", {}); await leave(b); toast(L("पेमेंट नोंदवले, ग्राहकाला पावती ", "Payment recorded; receipt ") + r.receipt + L(" गेली", " sent to the customer")); refresh(); }),
  creject: (d, b) => { if (confirm(L("हे पेमेंट मिळाले नाही असे नोंदवायचे का?", "Record that this payment was not received?"))) run(async () => { await api(`/barber/claims/${d.id}/reject`, "POST", {}); await leave(b); toast(L("ग्राहकाला कळवले", "Customer told")); refresh(); }); },
  eye: (d, b) => { const i = b.parentElement.querySelector("input"), show = i.type === "password"; i.type = show ? "text" : "password"; b.innerHTML = show ? ico.eyeoff : ico.eye; b.setAttribute("aria-label", show ? L("पासवर्ड लपवा", "Hide password") : L("पासवर्ड दाखवा", "Show password")); i.focus(); i.setSelectionRange(i.value.length, i.value.length); },
  install: async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice.catch(() => {}); deferredInstall = null; paintInstall(); },
  logout: () => run(async () => { await disablePush(); await api("/logout", "POST"); cache.clear(); me = null; stopNotif(); go("/login", true); }),
  close: () => $$("dialog[open]").pop()?.close(),
  copy: d => navigator.clipboard?.writeText(d.v).then(() => toast(L("कोड कॉपी झाला", "Copied"))),
  bell: bellDialog,
  perm: () => Notification.requestPermission().then(async p => {
    const ok = p === "granted" && await enablePush();
    toast(ok ? L("फोन सूचना चालू झाल्या", "Phone notifications turned on") : L("सूचना चालू होऊ शकल्या नाहीत", "Could not turn on notifications"), !ok);
    $("dialog[open]")?.close(); pushBanner();
  }),
  pAdd: d => ask(`${L("नवीन", "New")} ${NOUN[d.base]}`, [F.name(""), F.user("")], L("जोडा", "Add"), async v => { await api(d.base, "POST", v); refresh(); }),
  pEdit: d => { const p = people.find(x => x.id == d.id); ask(L("बदल करा", "Edit"), [F.name(p.name), F.user(p.username)], L("जतन करा", "Save"), async v => { await api(`${d.base}/${d.id}`, "PATCH", v); refresh(); }); },
  pToggle: d => run(async () => { await api(`${d.base}/${d.id}`, "PATCH", { is_active: d.on === "1" }); refresh(); }),
  pCode: d => { if (d.reg === "1" && !confirm(L("पासवर्ड रीसेट करायचा? जुना पासवर्ड बंद होईल आणि नवीन नोंदणी कोड मिळेल.", "Reset the password? The old one stops working and you get a new registration code."))) return; run(async () => { await api(`${d.base}/${d.id}/code`, "POST"); refresh(); }); },
  pDel: (d, b) => { if (confirm(L("हे कायमचे हटवायचे का? त्यांच्या सर्व भेटी व हिशोबही हटतील.", "Delete permanently? All their visits and accounts are deleted too.") + (d.base === "/admin/barbers" ? L(" बुकिंग असलेल्या ग्राहकांना रद्द झाल्याचे कळवले जाईल.", " Customers with bookings will be told they are cancelled.") : ""))) run(async () => { await api(`${d.base}/${d.id}`, "DELETE"); await leave(b); refresh(); }); },
  avail: () => run(async () => { const was = me.is_available; me.is_available = !was; paintAvail(); try { me.is_available = (await api("/barber/availability", "PATCH", { is_available: !was })).is_available; } catch (e) { me.is_available = was; throw e; } finally { paintAvail(); } }),
  start: d => run(async () => { await api(`/appointments/${d.id}/start`, "POST", {}); toast(L("भेट स्वीकारली, वेळ मोजला जात आहे", "Visit accepted; timing started")); refresh(); }),
  done: d => billDialog(byId[d.id]),
  pmode: d => { pmode = d.m; const dl = $("dialog[open]"); if (!dl) return; const i = $("#paid", dl); if (d.m === "part" && i && +i.value === dl._a.total) { i.value = ""; setTimeout(() => i.focus(), 50); } dl._upd(); },
  ufilter: d => { ufilter = d.f; refresh(); },
  udhariAdd: d => ask(`${L("उधार नोंदवा —", "Record credit —")} ${esc(d.name)}`, [{ name: "amount", label: L("उधार रक्कम (₹)", "Credit amount (₹)"), value: "", attrs: "required type=number inputmode=numeric min=1 max=1000000" }, { name: "note", label: L("कारण / टीप (ऐच्छिक)", "Reason / note (optional)"), value: "", attrs: 'maxlength="100"' }], L("नोंदवा", "Record"), async v => { await api(`/barber/customers/${d.id}/udhari`, "POST", { amount: +v.amount, note: v.note || null }); toast(L("उधार नोंदवले", "Credit recorded")); refresh(); }),
  bcancel: d => cancelDialog(byId[d.id]),
  voidv: d => cancelDialog(byId[d.id], "void"),
  aReset: () => ask(L("ग्राहकाचा पासवर्ड बदला", "Reset a customer password"), [F.mobile(""), { name: "password", label: L("नवीन पासवर्ड", "New password"), value: "", attrs: 'required type="password" minlength="6" maxlength="64" autocomplete="new-password"' }], L("जतन करा", "Save"), async v => { const r = await api("/admin/customers/password", "POST", v); toast(L(`${r.name} यांचा पासवर्ड बदलला`, `Password changed for ${r.name}`)); }),
  reason: d => { const i = $("dialog[open] #why"); if (i) { i.value = d.v; i.focus(); } },
  method: d => { method = d.m; const s = $("dialog[open] #mseg"); if (s) s.innerHTML = mseg(); },
  cancel: (d, b) => { if (confirm(L("ही भेट रद्द करायची का?", "Cancel this booking?"))) run(async () => { await api(`/appointments/${d.id}/cancel`, "POST", {}); await leave(b); refresh(); }); },
  myresch: d => run(async () => { rsch = { a: byId[d.id], mine: true }; modal(SKEL, "rs"); await loadResch(); }),
  resch: d => run(async () => { rsch = { a: byId[d.id] }; modal(SKEL, "rs"); await loadResch(); }),
  rdate: d => run(() => loadResch(d.date)),
  rpick: d => { rsch.time = d.time; paintResch(); },
  rgo: () => run(async () => { try { await api(`/appointments/${rsch.a.id}/${rsch.mine ? "change-time" : "reschedule"}`, "POST", { date: rsch.date, time: rsch.time, reason: $("#rwhy").value }); $("#rs").close(); toast(rsch.mine ? L("वेळ बदलली, न्हाव्याला कळवले", "Time changed; your barber has been told") : L("वेळ बदलली, ग्राहकाला सूचना गेली", "Time changed; customer notified")); refresh(); } catch (e) { toast(e.message, true); await loadResch(rsch.date); } }),
  custHist: d => run(() => custHist(d.id)),
  pay: d => { $("dialog[open]")?.close(); payDialog(d.id, +d.bal, d.name); },
  range: d => { hrange = d.r; refresh(); },
  svAdd: () => ask(L("नवीन सेवा", "New service"), [F.sname(""), F.sen(""), F.price(""), F.dur(30)], L("जोडा", "Add"), async v => { await api("/barber/services", "POST", { name: v.name, name_en: v.name_en, price: +v.price, duration_min: +v.duration_min }); refresh(); }),
  svEdit: d => { const s = svcs.find(x => x.id == d.id); ask(L("सेवा बदला", "Edit service"), [F.sname(s.name_mr), F.sen(s.name_en), F.price(s.price || ""), F.dur(s.duration_min)], L("जतन करा", "Save"), async v => { await api(`/barber/services/${d.id}`, "PATCH", { name: v.name, name_en: v.name_en, price: +v.price, duration_min: +v.duration_min }); refresh(); }); },
  svToggle: (d, b) => run(async () => { b.setAttribute("aria-checked", d.on === "1"); b.closest(".card").classList.toggle("dim", d.on !== "1"); try { await api(`/barber/services/${d.id}`, "PATCH", { is_active: d.on === "1" }); } finally { refresh(); } }),
  svDel: d => { if (confirm(L("ही सेवा हटवायची का?", "Delete this service?"))) run(async () => { await api(`/barber/services/${d.id}`, "DELETE"); refresh(); }); },
  book: d => run(() => openBook(d)),
  svc: d => { const id = +d.id; bk.sel.has(id) ? bk.sel.delete(id) : bk.sel.add(id); bk.time = null; bk.mode === "slot" ? run(() => loadBkSlots(bk.date)) : paintBook(); },
  bmode: d => { bk.mode = d.mode; bk.time = null; d.mode === "slot" ? run(() => loadBkSlots(bk.date)) : paintBook(); },
  bdate: d => run(() => loadBkSlots(d.date)),
  bpick: d => { bk.time = d.time; paintBook(); },
  bgo: () => run(async () => {
    const slot = bk.mode === "slot";
    try { await api("/appointments", "POST", { barber_id: bk.id, service_ids: [...bk.sel], kind: slot ? "slot" : "queue", date: slot ? bk.date : null, time: slot ? bk.time : null }); $("#bk").close(); toast(slot ? L("वेळ आरक्षित झाली", "Time reserved") : L("तुम्ही रांगेत सामील झालात", "You have joined the queue")); window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" }); refresh(); }
    catch (e) { toast(e.message, true); if (slot) await loadBkSlots(bk.date); }
  }),
};
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-link]");
  if (a) { e.preventDefault(); if (a.getAttribute("href") !== location.pathname) go(a.getAttribute("href")); return; }
  const b = e.target.closest("[data-act]"); if (b && acts[b.dataset.act]) acts[b.dataset.act](b.dataset, b);
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
(async () => {
  for (let n = 0; ; n++) {
    try { me = await api("/me", "GET", null, 30000); break; }
    catch (e) {
      if (e.status === 401 || (n > 0 && location.pathname === "/") || !$("#boot")) break;
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  route();
})();
