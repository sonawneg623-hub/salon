"use strict";
const APP = "Raj Faded Studio";
const $ = (s, e = document) => e.querySelector(s);
const $$ = (s, e = document) => [...e.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const ini = n => esc(Array.from(n || "?")[0]);
const rs = n => "₹" + Number(n || 0).toLocaleString("en-IN");
const mins = n => { n = +n || 0; const h = Math.floor(n / 60), m = n % 60; return (h ? h + " तास" : "") + (h && m ? " " : "") + (m || !h ? m + " मिनिटे" : ""); };
const PAL = ["#7C6BFF", "#22D3EE", "#34D399", "#FBBF24", "#FB5C86", "#38BDF8"];
const GR = [["#7C6BFF", "#22D3EE"], ["#10B981", "#22D3EE"], ["#FBBF24", "#FB5C86"], ["#FB5C86", "#8B5CF6"], ["#38BDF8", "#6366F1"], ["#F472B6", "#FB923C"]];
const hash = x => [...String(x || "")].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const avs = n => { const [a, b] = GR[hash(n) % GR.length]; return `--a:${a};--b:${b}`; };
const NOUN = { "/admin/barbers": "न्हावी" };
const SKEL = '<div class="card skel"></div><div class="card skel"></div>';
const EMPTY = t => `<p class="empty">${t}</p>`;
const reduced = matchMedia("(prefers-reduced-motion:reduce)").matches;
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

const per = h => h < 12 ? "सकाळी" : h < 16 ? "दुपारी" : h < 20 ? "सायंकाळी" : "रात्री";
const tparts = t => { const [h, m] = t.split(":").map(Number); return [per(h), `${h % 12 || 12}:${String(m).padStart(2, "0")}`]; };
const fmtT = t => tparts(t).join(" ");
const fmtD = iso => new Date(iso + "T00:00:00").toLocaleDateString("mr-IN", { weekday: "short", day: "numeric", month: "short" });
const dayLbl = (x, i) => i === 0 ? "आज" : i === 1 ? "उद्या" : fmtD(x);

async function api(p, m = "GET", b) {
  let r;
  try { r = await fetch("/api" + p, { method: m, headers: b ? { "Content-Type": "application/json" } : {}, body: b ? JSON.stringify(b) : undefined }); }
  catch { throw new Error("इंटरनेट कनेक्शन तपासा"); }
  const d = await r.json().catch(() => null);
  if (r.status === 401 && me) { me = null; stopNotif(); go("/login", true); }
  if (!r.ok) throw new Error(typeof d?.detail === "string" ? d.detail : "काहीतरी चुकले, पुन्हा प्रयत्न करा");
  return d;
}
function toast(m, bad) { const t = document.createElement("div"); t.className = "toast" + (bad ? " bad" : ""); t.textContent = (bad ? "" : "✓ ") + m; document.body.append(t); setTimeout(() => t.remove(), 3400); }
const run = async f => { try { await f(); } catch (e) { toast(e.message, true); } };
const refresh = () => reload().catch(() => {});
// entrance animation plays only when a list first appears, not on every 5-second refresh
function put(el, html) { if (!el) return; const fresh = el.dataset.p !== "1"; el.dataset.p = html.trim() ? "1" : "0"; el.classList.toggle("fresh", fresh); el.innerHTML = html; }
function count(b, n, pre = "") {
  const f = v => pre + v.toLocaleString("en-IN");
  if (!n || reduced) { b.textContent = f(n); return; }
  const t0 = performance.now(), step = t => { const k = Math.min(1, (t - t0) / 700); b.textContent = f(Math.round(n * (1 - Math.pow(1 - k, 3)))); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function stats(items) {
  const el = $("#stats"); if (!el) return;
  const first = !el.dataset.p; el.dataset.p = 1;
  el.innerHTML = items.map(([n, l, pre = "", c = "violet"]) => `<div class="stat c-${c}"><b data-n="${n}" data-pre="${pre}">${pre}${first ? 0 : Number(n).toLocaleString("en-IN")}</b><span>${l}</span></div>`).join("");
  if (first) $$("b", el).forEach(b => count(b, +b.dataset.n, b.dataset.pre));
}
const leave = async b => { const c = b?.closest(".card"); if (c) { c.classList.add("out"); await new Promise(r => setTimeout(r, 260)); } };
function poll(fn) { clearInterval(timer); reload = fn; fn().catch(e => toast(e.message, true)); timer = setInterval(() => { if (!document.hidden) fn().catch(() => {}); }, 5000); }
document.addEventListener("visibilitychange", () => { if (!document.hidden && me) { refresh(); pollNotif(); } });

/* ---------- routing: real URLs (/login, /barber/history, ...) ---------- */
const HOME = { admin: "/admin", barber: "/barber", customer: "/customer" };
function go(path, replace) { history[replace ? "replaceState" : "pushState"](null, "", path); route(); window.scrollTo(0, 0); }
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
    if (me.role === "customer") run(async () => { const r = await api("/join/" + pending, "POST", {}); toast(r.barber + " तुमच्या न्हाव्यांमध्ये जोडले"); refresh(); });
  }
  const V = {
    admin: { "/admin": adminView },
    barber: { "/barber": () => barberView("today"), "/barber/customers": () => barberView("cust"), "/barber/services": servicesView, "/barber/udhari": udhariView, "/barber/history": historyView },
    customer: { "/customer": customerView, "/customer/history": custHistoryView },
  }[me.role];
  (V[p] || (() => go(HOME[me.role], true)))();
}
window.addEventListener("popstate", route);
const nav = items => `<nav class="nav">${items.map(([h, i, l, c]) => `<a data-link href="${h}" style="--c:${c}" class="${(location.pathname.replace(/\/+$/, "") || "/") === h ? "on" : ""}"><span class="ic">${i}</span><span>${l}</span></a>`).join("")}</nav>`;
const BNAV = [["/barber", ico.today, "आज", "#10B981"], ["/barber/customers", ico.users, "ग्राहक", "#38BDF8"], ["/barber/services", ico.tag, "सेवा", "#F59E0B"], ["/barber/udhari", ico.wallet, "उधार", "#FB5C86"], ["/barber/history", ico.history, "इतिहास", "#8B7BFF"]];
const CNAV = [["/customer", ico.home, "होम", "#F59E0B"], ["/customer/history", ico.history, "इतिहास", "#8B7BFF"]];

function layout(hero, body, navHtml = "") {
  document.body.dataset.role = me.role;
  $("#app").className = navHtml ? "hasnav" : "";
  $("#app").innerHTML = `<header class="hdr"><div class="pole"></div><div class="bar wrap"><div class="brand"><img class="emb" src="/static/emblem.webp" alt=""><span>RAJ FADED STUDIO</span></div><div class="hr"><button class="ghost mini" data-act="install" id="inst" hidden>ॲप इंस्टॉल करा</button>${me.role !== "admin" ? `<button class="bell" data-act="bell" aria-label="सूचना">${ico.bell}<b id="badge" hidden>0</b></button>` : ""}<button class="link" data-act="logout">बाहेर पडा</button></div></div></header><section class="hero2"><div class="wrap">${hero}</div></section><main class="wrap">${body}</main>${navHtml}`;
  paintBell(); paintInstall();
}
function modal(html, id) { const d = document.createElement("dialog"); if (id) d.id = id; d.innerHTML = html; document.body.append(d); d.addEventListener("close", () => d.remove()); d.showModal(); return d; }
function ask(title, fields, ok, fn) {
  const d = modal(`<form><h3>${title}</h3>${fields.map(f => `<label>${f.label}<input name="${f.name}" value="${esc(f.value)}" ${f.attrs}></label>`).join("")}<p class="err"></p><div class="row"><button type="button" class="ghost" data-act="close">रद्द करा</button><button class="primary">${ok}</button></div></form>`);
  $("form", d).onsubmit = async e => { e.preventDefault(); try { await fn(Object.fromEntries(new FormData(e.target))); d.close(); } catch (x) { $(".err", d).textContent = x.message; } };
}
const F = {
  name: v => ({ name: "name", label: "नाव", value: v, attrs: "required minlength=2 maxlength=80" }),
  user: v => ({ name: "username", label: "वापरकर्ता नाव (लॉगिनसाठी)", value: v, attrs: 'required pattern="[a-zA-Z0-9_.]{3,30}" autocapitalize="none"' }),
  mobile: v => ({ name: "mobile", label: "मोबाईल नंबर", value: v, attrs: 'required type="tel" inputmode="numeric" maxlength="10" pattern="[6-9][0-9]{9}"' }),
  sname: v => ({ name: "name", label: "सेवेचे नाव", value: v, attrs: "required minlength=2 maxlength=40" }),
  price: v => ({ name: "price", label: "किंमत (₹)", value: v, attrs: "required type=number inputmode=numeric min=1 max=100000" }),
  dur: v => ({ name: "duration_min", label: "लागणारा वेळ (मिनिटे)", value: v, attrs: "required type=number inputmode=numeric min=5 max=480 step=5" }),
};
const mseg = () => `<button type="button" class="${method === "cash" ? "on" : ""}" data-act="method" data-m="cash">रोख</button><button type="button" class="${method === "upi" ? "on" : ""}" data-act="method" data-m="upi">UPI</button>`;
const dateChips = (dates, sel, act) => `<div class="dates">${dates.map((x, i) => `<button type="button" class="${x === sel ? "on" : ""}" data-act="${act}" data-date="${x}">${dayLbl(x, i)}</button>`).join("")}</div>`;
const slotGrid = (slots, sel, act) => `<div class="slots">${slots.map((s, i) => { const [p, t] = tparts(s.time); return `<button type="button" style="--i:${i}" class="${s.time === sel ? "pick" : ""}" ${s.free ? "" : "disabled"} data-act="${act}" data-time="${s.time}"><small>${s.lunch ? "जेवण" : p}</small><b>${t}</b></button>`; }).join("")}</div>`;
const slotsOrNote = (slots, sel, act, note) => note ? `<p class="empty">${esc(note)}</p>` : slots.length ? slotGrid(slots, sel, act) : `<p class="empty">या दिवशी वेळ शिल्लक नाही.</p>`;
const statusChip = a => a.status === "expired" ? `<span class="chip off">कालबाह्य</span>` : a.status === "cancelled" ? `<span class="chip off">रद्द</span>` : a.pay_pending ? `<span class="chip warn">पेमेंट नोंद बाकी</span>` : a.due === 0 ? `<span class="chip ok">पूर्ण भरले</span>` : `<span class="chip warn">${a.paid ? "अंशतः · " : "उधार · "}बाकी ${rs(a.due)}</span>`;

/* ---------- install as an app (PWA) ---------- */
let deferredInstall = null;
const standalone = () => matchMedia("(display-mode:standalone)").matches || navigator.standalone;
function paintInstall() {
  const can = !!deferredInstall && !standalone();
  $$("#inst,#inst2").forEach(b => { b.hidden = !can; });
  const h = $("#ioshint"); if (h) h.hidden = !(/iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone());
}
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferredInstall = e; paintInstall(); });
window.addEventListener("appinstalled", () => { deferredInstall = null; paintInstall(); toast("ॲप इंस्टॉल झाले"); });

/* ---------- notifications (customer) ---------- */
function paintBell() { const b = $("#badge"); if (b) { b.textContent = nData.unread; b.hidden = !nData.unread; } }
function sysNotify(n) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  navigator.serviceWorker?.ready.then(r => r.showNotification(n.title, { body: n.body, icon: "/static/icon-192.png", tag: "n" + n.id })).catch(() => {});
}
async function pollNotif() {
  if (!me || me.role === "admin") return;
  try {
    const d = await api("/notifications");
    if (nSeen >= 0) d.items.filter(i => i.id > nSeen && !i.read).reverse().forEach(n => { toast(n.title, n.kind === "cancel"); sysNotify(n); });
    nSeen = Math.max(nSeen, 0, ...d.items.map(i => i.id)); nData = d; paintBell();
  } catch {}
}
function startNotif() { nSeen = -1; pollNotif(); nTimer = setInterval(pollNotif, 5000); }
function stopNotif() { clearInterval(nTimer); nTimer = null; nData = { unread: 0, items: [] }; }
function notesHtml() {
  const perm = "Notification" in window && Notification.permission === "default";
  return `<h3>सूचना</h3>${nData.items.length ? `<div class="row nrow"><button class="ghost mini" data-act="nReadAll" ${nData.unread ? "" : "disabled"}>सर्व वाचले म्हणून नोंदवा</button><button class="ghost mini danger" data-act="nClear">सर्व साफ करा</button></div>` : ""}
  ${nData.items.map(n => `<div class="note ${n.kind} ${n.read ? "" : "new"}"><b>${esc(n.title)}</b><p>${esc(n.body)}</p><small>${esc(n.when)}</small><div class="nacts">${n.read ? "" : `<button class="link" data-act="nRead" data-id="${n.id}">वाचले म्हणून नोंदवा</button>`}<button class="link" data-act="nDel" data-id="${n.id}">हटवा</button></div></div>`).join("") || EMPTY("अजून कोणतीही सूचना नाही.")}
  ${perm ? `<button class="ghost wide" data-act="perm" style="margin-top:10px">फोनवर सूचना चालू करा</button>` : ""}<div class="row"><button class="ghost" data-act="close">बंद करा</button></div>`;
}
const bellDialog = () => modal(notesHtml(), "nd");
async function nRefresh() { await pollNotif(); const d = $("#nd"); if (d) d.innerHTML = notesHtml(); }

/* ---------- public homepage ---------- */
const SALON = {
  address: "नगर संभाजीनगर हायवे, अशा भेळ शेजारी, नेवासा फाटा",
  phones: [["९६५७५६९१५२", "9657569152"], ["९७३०७३४६१४", "9730734614"]],
  services: ["केस कापणे", "दाढी", "फॅन्सी दाढी", "स्पा", "ब्लीच", "हेअर कलर"],
};
const phoneIco = svg('<path d="M5 4h4l2 5-2.5 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>');
const pinIco = svg('<path d="M12 21s-7-5.800-7-11.500a7 7 0 0 1 14 0C19 15.200 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>');
function homeView() {
  clearInterval(timer); delete document.body.dataset.role;
  const map = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(SALON.address);
  const [, first] = SALON.phones[0];
  $("#app").className = "home";
  $("#app").innerHTML = `<div class="pole"></div>
  <header class="htop"><div class="hwrap"><a data-link href="/" class="brand"><img class="emb" src="/static/emblem.webp" alt=""><span>RAJ FADED STUDIO</span></a><a data-link href="/login" class="ghost">लॉगिन</a></div></header>
  <main>
   <section class="hhero hwrap">
    <div class="mirror"><img src="/static/logo-gold.webp" alt="${APP}" width="640" height="516"></div>
    <div class="hcopy"><h1>हेअरकट साठी बुकिंग करा<br>तेही घरबसल्या&nbsp;!!</h1><p>न्हावी निवडा, सेवा निवडा आणि सोयीची वेळ आरक्षित करा. तुमचा क्रमांक फोनवरच पाहा.</p>
     <div class="hcta"><a data-link href="/login" class="gold">वेळ आरक्षित करा</a><a class="ghost" href="tel:+91${first}">${phoneIco} कॉल करा</a></div></div>
   </section>
   <section class="hwrap hsec"><h2>आमच्या सेवा</h2><ul class="board">${SALON.services.map(x => `<li>${x}</li>`).join("")}</ul><p class="hnote">प्रत्येक सेवेचा दर आणि लागणारा वेळ लॉगिन केल्यावर दिसतो.</p></section>
   <section class="hwrap hsec"><h2>पहिल्यांदा येताय?</h2><ol class="steps"><li><b>QR स्कॅन करा</b><span>सलूनमध्ये लावलेला तुमच्या न्हाव्याचा QR फोनच्या कॅमेऱ्याने स्कॅन करा.</span></li><li><b>नोंदणी करा</b><span>नाव, मोबाईल नंबर आणि पासवर्ड टाका.</span></li><li><b>वेळ ठरवा</b><span>रांगेत सामील व्हा किंवा पुढची वेळ आरक्षित करा.</span></li></ol></section>
   <section class="hwrap hsec visit" id="visit"><h2>आम्हाला भेट द्या</h2>
    <div class="vgrid"><div class="vcard"><h3>${pinIco} पत्ता</h3><address>नगर संभाजीनगर हायवे,<br>अशा भेळ शेजारी, नेवासा फाटा</address><a class="ghost" href="${map}" target="_blank" rel="noopener">नकाशावर पाहा</a></div>
    <div class="vcard"><h3>${phoneIco} संपर्क</h3>${SALON.phones.map(([mr, n]) => `<a class="num" href="tel:+91${n}">${mr}</a>`).join("")}<p class="hnote">कॉल करण्यासाठी नंबरवर दाबा.</p></div></div>
   </section>
  </main>
  <footer class="hfoot hwrap"><p>${APP}, नेवासा फाटा</p><button class="ghost" data-act="install" id="inst2" hidden>ॲप इंस्टॉल करा</button><p class="hnote" id="ioshint" hidden>iPhone वर: खाली शेअर बटण दाबा, नंतर “Add to Home Screen” निवडा.</p></footer>`;
  paintInstall();
}

/* ---------- login / registration ---------- */
// the scanned barber code survives a reload or a switch to the login tab
const store = {
  v: "",
  get() { try { return sessionStorage.getItem("join") || this.v; } catch { return this.v; } },
  set(x) { this.v = x; try { x ? sessionStorage.setItem("join", x) : sessionStorage.removeItem("join"); } catch {} },
};
const mobileField = `<label>मोबाईल नंबर (१० अंकी)<input name="mobile" type="tel" inputmode="numeric" maxlength="10" pattern="[6-9][0-9]{9}" autocomplete="tel-national" required></label>`;
const pwField = auto => `<label>पासवर्ड<span class="pw"><input name="password" type="password" minlength="6" autocomplete="${auto}" required><button type="button" class="eye" data-act="eye" aria-label="पासवर्ड दाखवा">${ico.eye}</button></span></label>`;
function authView(mode = "login", role = "customer", join = "") {
  clearInterval(timer); delete document.body.dataset.role;
  const reg = mode === "register", code = join || store.get();
  const regHref = code ? "/join/" + code : "/register";
  const fields = !reg
    ? `<label>मोबाईल नंबर (ग्राहक) किंवा वापरकर्ता नाव (न्हावी)<input name="username" autocomplete="username" autocapitalize="none" required></label>${pwField("current-password")}`
    : role === "barber"
      ? `<p class="hint">प्रशासकाने दिलेला नोंदणी कोड येथे टाका.</p><label>वापरकर्ता नाव<input name="username" autocomplete="username" autocapitalize="none" required></label><label>नोंदणी कोड<input name="code" autocapitalize="characters" maxlength="12" required></label>${pwField("new-password")}`
      : code
        ? `<p class="hint" id="jb">न्हाव्याची माहिती येत आहे…</p><label>नाव<input name="name" autocomplete="name" minlength="2" maxlength="80" required></label>${mobileField}${pwField("new-password")}`
        : `<p class="empty">नोंदणीसाठी तुमच्या न्हाव्याचा QR फोनच्या कॅमेऱ्याने स्कॅन करा.</p>`;
  const form = !reg || role === "barber" || code;
  $("#app").className = "authwrap";
  $("#app").innerHTML = `<div class="pole"></div><section class="hero2"><div class="wrap"><h1 class="sr-only">${APP}</h1><a data-link href="/" class="herologo" aria-label="मुख्य पान"><img src="/static/logo-gold.webp" alt="${APP}" width="640" height="516"><i class="shine"></i></a><p class="lead">हेअरकट साठी बुकिंग करा तेही घरबसल्या&nbsp;!!</p></div></section>
  <div class="sheet"><div class="tabs"><a data-link href="/login" class="${reg ? "" : "on"}">लॉगिन</a><a data-link href="${regHref}" class="${reg ? "on" : ""}">नोंदणी</a></div>
  <form id="af">${fields}<p class="err" id="ae"></p>${form ? `<button class="primary wide">${reg ? "नोंदणी करा" : "लॉगिन करा"}</button>` : ""}</form>
  ${reg ? `<p class="hint" style="text-align:center">${role === "barber" ? `<a data-link href="${regHref}">ग्राहक नोंदणी</a>` : `न्हावी आहात? <a data-link href="/register/barber">येथे नोंदणी करा</a>`}</p>` : ""}
  <button class="ghost wide" data-act="install" id="inst2" hidden style="margin-top:12px">ॲप इंस्टॉल करा</button><p class="hint" id="ioshint" hidden>iPhone वर: खाली शेअर बटण दाबा, नंतर “Add to Home Screen” निवडा.</p></div>`;
  paintInstall();
  if (reg && role === "customer" && code) api("/join/" + code).then(r => { const e = $("#jb"); if (e) e.innerHTML = `<b>${esc(r.barber)}</b> यांच्याकडे नोंदणी करा. खाते आधीच असेल तर लॉगिन करा.`; }).catch(x => { store.set(""); const e = $("#jb"); if (e) e.textContent = x.message; });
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
  if (base === "/admin/barbers") stats([[people.length, "एकूण न्हावी", "", "violet"], [people.filter(p => p.registered && p.is_active && p.is_available).length, "आता उपलब्ध", "", "emerald"], [pending, "नोंदणी बाकी", "", "amber"]]);
  else stats([[people.length, "एकूण ग्राहक", "", "sky"], [people.filter(p => p.balance > 0).length, "उधार असलेले", "", "amber"], [people.reduce((s, p) => s + Math.max(0, p.balance || 0), 0), "एकूण उधार", "₹", "rose"]]);
  put($("#people"), people.map(p => base === "/admin/barbers" ? pcard(p, base) : ccard(p, base)).join("") || EMPTY(base === "/admin/barbers" ? 'अजून कोणीही नाही. वर "नवीन" बटण दाबून सुरुवात करा.' : "अजून ग्राहक नाहीत. वरचा QR त्यांना स्कॅन करायला सांगा."));
}
const stChip = p => !p.registered ? `<span class="chip warn">नोंदणी बाकी</span>` : p.is_active ? `<span class="chip ok">सक्रिय</span>` : `<span class="chip off">निष्क्रिय</span>`;
const codeBox = p => p.code ? `<p class="code">नोंदणी कोड: <b>${esc(p.code)}</b> <button class="link" data-act="copy" data-v="${esc(p.code)}">कॉपी करा</button></p>` : "";
function manageBtns(p, base) {
  const d = `data-base="${base}" data-id="${p.id}"`;
  return `<button class="ghost mini" data-act="pEdit" ${d}>बदल करा</button><button class="ghost mini" data-act="pToggle" ${d} data-on="${p.is_active ? 0 : 1}">${p.is_active ? "निष्क्रिय करा" : "सक्रिय करा"}</button><button class="ghost mini" data-act="pCode" ${d} data-reg="${p.registered ? 1 : 0}">${p.registered ? "पासवर्ड रीसेट" : "नवीन कोड"}</button><button class="ghost mini danger" data-act="pDel" ${d}>हटवा</button>`;
}
function pcard(p, base) {
  const live = p.registered && p.is_active;
  return `<article class="card"><div class="top"><div class="id"><span class="av" style="${avs(p.name)}">${ini(p.name)}${live ? `<i class="dot ${p.is_available ? "on" : ""}"></i>` : ""}</span><div><h3>${esc(p.name)}</h3><p class="sub">@${esc(p.username)}</p></div></div><div class="chips">${stChip(p)}${live ? `<span class="chip ${p.is_available ? "ok live" : "off"}">${p.is_available ? "उपलब्ध" : "अनुपलब्ध"}</span>` : ""}</div></div>${codeBox(p)}<div class="acts">${manageBtns(p, base)}</div></article>`;
}
function ccard(p, base) {
  const d = `data-base="${base}" data-id="${p.id}"`;
  const manage = p.shared ? "" : `<button class="ghost mini" data-act="cEdit" ${d}>बदल करा</button><button class="ghost mini" data-act="cPass" ${d}>नवीन पासवर्ड</button><button class="ghost mini" data-act="pToggle" ${d} data-on="${p.is_active ? 0 : 1}">${p.is_active ? "निष्क्रिय करा" : "सक्रिय करा"}</button><button class="ghost mini danger" data-act="pDel" ${d}>हटवा</button>`;
  return `<article class="card"><div class="top"><div class="id"><span class="av" style="${avs(p.name)}">${ini(p.name)}</span><div><h3>${esc(p.name)}</h3><p class="sub">${p.mobile ? "मोबाईल: " + esc(p.mobile) : "मोबाईल नंबर नाही"}</p></div></div><div class="chips">${p.is_active ? "" : `<span class="chip off">निष्क्रिय</span>`}${p.balance > 0 ? `<span class="chip warn">उधार ${rs(p.balance)}</span>` : ""}</div></div>
  <div class="meta"><span>${p.visits} भेटी पूर्ण</span></div>
  <div class="acts"><button class="ghost mini" data-act="custHist" data-id="${p.id}">इतिहास</button><button class="ghost mini" data-act="udhariAdd" data-id="${p.id}" data-name="${esc(p.name)}">उधार जोडा</button>${p.balance > 0 ? `<button class="go mini" data-act="pay" data-id="${p.id}" data-bal="${p.balance}" data-name="${esc(p.name)}">रक्कम जमा</button>` : ""}${manage}</div></article>`;
}

/* ---------- barber: registration QR (one permanent QR for all of this barber's customers) ---------- */
let joinQR = null;
const joinHtml = q => `<p class="sub">ग्राहकाने हा QR फोनच्या कॅमेऱ्याने स्कॅन करून नाव, मोबाईल नंबर आणि पासवर्ड टाकावा. हा QR नेहमी तोच राहतो, त्यामुळे दुकानात छापून लावा.</p><img class="qrbig" src="${q.card}" alt="${esc(q.name)} — ग्राहक नोंदणी QR"><div class="row"><a class="gold" download="${esc(q.file)}" href="${q.card}">QR डाउनलोड करा</a><button class="ghost" data-act="copy" data-v="${esc(q.url)}">लिंक कॉपी करा</button></div>`;
async function qrCard(src, name) {  // the printable picture: studio, barber name, QR (drawn here so Marathi names render correctly)
  const img = new Image(); img.src = src; await img.decode();
  const hint = "स्कॅन करून नोंदणी करा", font = px => `700 ${px}px Mukta, "Noto Sans Devanagari", sans-serif`;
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
  layout(`<h2 class="hi"><span class="gname">प्रशासक पॅनेल</span></h2><p class="lead">न्हावी जोडा, बदला आणि व्यवस्थापित करा.</p><div id="stats" class="stats"></div>`,
    `<div class="sechead"><h2 class="sec">न्हावी</h2><button class="primary" data-act="pAdd" data-base="/admin/barbers">${ico.plus} नवीन न्हावी</button></div><div id="people">${SKEL}</div>`);
  poll(() => loadPeople("/admin/barbers"));
}

/* ---------- barber: today / customers ---------- */
function barberView(tab) {
  layout(`<h2 class="hi">नमस्कार,<br><span class="gname">${esc(me.name)}</span></h2><section id="shop"></section><section id="av"></section><div id="lunch"></div><div id="stats" class="stats"></div>`,
    tab === "today" ? `<button class="ghost wide" data-act="joinqr" style="margin-bottom:10px">${ico.qr} ग्राहक नोंदणी QR</button><div id="today">${SKEL}</div>` : `<article class="card qrcard" id="joinbox"></article><h2 class="sec">माझे ग्राहक</h2><div id="people">${SKEL}</div>`, nav(BNAV));
  paintShop(); paintAvail(); paintLunch();
  if (tab !== "today") run(async () => { const q = await getJoinQR(), e = $("#joinbox"); if (e) e.innerHTML = `<h3>ग्राहक नोंदणी QR</h3>${joinHtml(q)}`; });
  poll(tab === "today" ? loadToday : () => loadPeople("/barber/customers"));
}
function paintShop() {
  const el = $("#shop"); if (!el) return;
  const on = me.shop_open;
  el.innerHTML = `<article class="card shop ${on ? "on" : ""}"><div class="top"><div><h3>${on ? "दुकान उघडे आहे" : me.closed_today ? "आज दुकान बंद आहे" : "दुकान अजून उघडलेले नाही"}</h3><p class="sub">वेळ: ${fmtT(me.open_time)} ते ${fmtT(me.close_time)} · बंद होण्याच्या वेळी आपोआप बंद</p></div><span class="chip ${on ? "ok live" : "off"}">${on ? "उघडे" : "बंद"}</span></div>
  <div class="row">${on ? `<button class="ghost danger" data-act="shopClose">दुकान बंद करा</button>` : `<button class="go" data-act="shopOpen">दुकान उघडा</button>${me.closed_today ? "" : `<button class="ghost" data-act="shopOff">आज सुट्टी</button>`}`}<button class="ghost" data-act="shopHours">${ico.edit} वेळ बदला</button></div></article>`;
}
function paintAvail() {
  const el = $("#av"); if (!el) return;
  el.hidden = !me.shop_open;
  const on = me.is_available && !me.full;
  el.className = "avail" + (on ? " on" : "");
  el.innerHTML = `<div><b>${on ? "तुम्ही उपलब्ध आहात" : "तुम्ही अनुपलब्ध आहात"}</b><p class="sub">${me.full ? "आजची शेवटची सेवा सुरू आहे, आज नवीन बुकिंग बंद" : on ? "ग्राहक तुमच्याकडे बुकिंग करू शकतात" : "आज नवीन बुकिंग करता येणार नाही"}</p></div><button class="sw" role="switch" aria-checked="${!!me.is_available}" aria-label="उपलब्धता" data-act="avail"></button>`;
}
const metaRow = a => `<div class="meta"><span>${rs(a.total)}</span><span>अंदाजे ${mins(a.duration)}</span></div>`;
let running = false;
const fmtClock = x => { x = Math.max(0, Math.floor(x)); const h = Math.floor(x / 3600), m = Math.floor(x % 3600 / 60), p = n => String(n).padStart(2, "0"); return (h ? h + ":" : "") + p(m) + ":" + p(x % 60); };
setInterval(() => $$(".tmr").forEach(e => { e.textContent = fmtClock(+e.dataset.s + (Date.now() - +e.dataset.t) / 1000); }), 1000);
const head = a => `<div class="top"><div class="id"><span class="av" style="${avs(a.customer)}">${ini(a.customer)}</span><div><h3>${esc(a.customer)}</h3><p class="sub">${esc(a.mobile || "")}</p></div></div>`;
const prio = a => a.priority ? `<p class="delay">पहिले प्राधान्य — आधी दुकान बंद असल्याने सेवा मिळाली नव्हती</p>` : "";
function apptCard(a) {
  byId[a.id] = a;
  const notYet = a.kind === "slot" && a.can_start === false, lock = running || notYet || !me.shop_open;
  const note = !me.shop_open ? "सेवा सुरू करण्यासाठी आधी दुकान उघडा." : notYet ? `ही भेट ${fmtT(a.time)} ची आहे, ${mins(a.starts_in)} नंतर सुरू करता येईल. आधी घ्यायची असल्यास "वेळ बदला" वापरा.` : running ? "आधी सुरू असलेली सेवा पूर्ण करा." : "";
  return `<article class="card">${head(a)}<span class="chip">${a.kind === "queue" ? "रांगेत क्र. " + a.pos : fmtD(a.date) + ", " + fmtT(a.time)}</span></div><p class="lines">${esc(a.items.join(", "))}</p>${metaRow(a)}${prio(a)}
  ${a.delay >= 5 ? `<p class="delay">अंदाजे सुरू होण्याची वेळ ${fmtT(a.eta)} — सुमारे ${a.delay} मिनिटे उशीर</p>` : ""}
  ${a.early ? `<div class="offer"><span>तुम्ही मोकळे आहात. ही भेट ${fmtT(a.early.time)} ला आधी घेता येईल.</span><button class="gold mini" data-act="prepone" data-id="${a.id}" data-date="${a.early.date}" data-time="${a.early.time}">आधी घ्या</button></div>` : ""}
  <div class="row three"><button class="go" data-act="start" data-id="${a.id}" ${lock ? "disabled" : ""}>स्वीकारा व सुरू करा</button><button class="ghost" data-act="resch" data-id="${a.id}">वेळ बदला</button><button class="ghost danger" data-act="bcancel" data-id="${a.id}">रद्द करा</button></div>${note ? `<p class="hint" style="margin:8px 2px 0">${note}</p>` : ""}</article>`;
}
function runCard(a) {
  a._t = Date.now(); byId[a.id] = a;
  return `<article class="card running">${head(a)}<span class="chip ok live">सुरू आहे</span></div><p class="lines">${esc(a.items.join(", "))}</p>
  <div class="timer"><b class="tmr" data-s="${a.elapsed}" data-t="${a._t}">${fmtClock(a.elapsed)}</b><span>लागलेला वेळ (अंदाजे ${mins(a.duration)})</span></div>${metaRow(a)}
  <div class="row"><button class="go" data-act="done" data-id="${a.id}">${ico.check} पूर्ण झाले</button><button class="ghost danger" data-act="bcancel" data-id="${a.id}">रद्द करा</button></div></article>`;
}
function paintLunch() {
  const el = $("#lunch"); if (!el) return;
  const set = me.lunch_start && me.lunch_end;
  el.innerHTML = `<button class="lunchbar" data-act="lunch"><span class="lic">${ico.lunch}</span><span class="lt"><b>जेवणाची वेळ</b><small>${set ? fmtT(me.lunch_start) + " ते " + fmtT(me.lunch_end) + " — या वेळेत स्लॉट दिसणार नाहीत" : "ठरवलेली नाही — ठरवण्यासाठी दाबा"}</small></span><span class="chev">${ico.edit}</span></button>`;
}
function lunchDialog() {
  const d = modal(`<h3>जेवणाची वेळ</h3><p class="sub">या वेळेत ग्राहकांना तुमचे बुकिंग स्लॉट दिसणार नाहीत.</p>
  <label>सुरू<input id="ls" type="time" value="${me.lunch_start || "13:00"}"></label><label>संपते<input id="le" type="time" value="${me.lunch_end || "14:00"}"></label><p class="err"></p>
  <div class="row"><button class="ghost" data-act="close">मागे</button><button class="primary" id="lgo">जतन करा</button></div>
  ${me.lunch_start ? `<button class="link" id="lclr" style="margin-top:14px;color:var(--muted)">जेवणाची वेळ काढून टाका</button>` : ""}`);
  const save = async body => {
    try { const r = await api("/barber/lunch", "PUT", body); Object.assign(me, r); d.close(); paintLunch(); toast(body.start ? "जेवणाची वेळ जतन केली" + (r.conflicts ? ` — या वेळेत ${r.conflicts} भेटी आधीच आहेत, त्या स्वतः बदला` : "") : "जेवणाची वेळ काढली"); refresh(); }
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
  stats([[s.done, "आज पूर्ण", "", "violet"], [s.collected, "आज जमा", "₹", "emerald"], [s.outstanding, "एकूण उधार", "₹", "rose"]]);
  const cl = d.claims || [];
  $("a[href='/barber']")?.setAttribute("data-n", cl.length);
  const unb = d.unbilled || [];
  put($("#today"), (unb.length ? `<h2 class="sec">पेमेंट नोंदवा <span class="count">${unb.length}</span></h2>${unb.map(unbilledCard).join("")}` : "") + (cl.length ? `<h2 class="sec">पेमेंट पडताळणी <span class="count">${cl.length}</span></h2>${cl.map(claimCard).join("")}` : "") + (running ? `<h2 class="sec">सध्या सुरू</h2>${d.running.map(runCard).join("")}` : "") + `<h2 class="sec">रांग <span class="count">${d.queue.length}</span></h2>${d.queue.map(apptCard).join("") || EMPTY("रांगेत कोणीही नाही.")}<h2 class="sec">आरक्षित वेळा <span class="count">${d.slots.length}</span></h2>${d.slots.map(apptCard).join("") || EMPTY("आरक्षित वेळा नाहीत.")}`);
}

function unbilledCard(a) {
  byId[a.id] = a;
  return `<article class="card">${head(a)}<span class="chip warn">पेमेंट बाकी</span></div><p class="lines">${esc(a.items.join(", "))}</p>${metaRow(a)}<p class="sub">दुकान बंद होताना आपोआप पूर्ण झाले (${esc(a.when)}).</p><div class="row"><button class="go" data-act="done" data-id="${a.id}">पेमेंट नोंदवा</button></div></article>`;
}
async function shopCall(path, msg) {
  const r = await api("/barber/shop/" + path, "POST", {});
  Object.assign(me, r); if (path === "close") me.full = false;
  paintShop(); paintAvail();
  toast(r.moved ? `दुकान उघडले. ${r.moved} भेटींच्या वेळा बदलल्या, ग्राहकांना कळवले` : msg); refresh();
}
function hoursDialog() {
  const d = modal(`<h3>दुकानाची वेळ</h3><p class="sub">रोज उघडण्याची आणि बंद होण्याची वेळ. बंद होण्याच्या वेळी दुकान आपोआप बंद होते आणि सुरू असलेली सेवा पूर्ण नोंदवली जाते.</p>
  <label>उघडण्याची वेळ<input id="ho" type="time" value="${me.open_time}"></label><label>बंद होण्याची वेळ<input id="hc" type="time" value="${me.close_time}"></label><p class="err"></p><div class="row"><button class="ghost" data-act="close">मागे</button><button class="primary" id="hgo">जतन करा</button></div>`);
  $("#hgo", d).onclick = async () => {
    try { const r = await api("/barber/shop/hours", "PUT", { open: $("#ho", d).value, close: $("#hc", d).value }); Object.assign(me, r); d.close(); paintShop(); toast("वेळ जतन केली" + (r.conflicts ? ` — ${r.conflicts} भेटी या वेळेबाहेर आहेत, त्या बदला` : "")); refresh(); }
    catch (x) { $(".err", d).textContent = x.message; }
  };
}

/* ---------- barber: bill, cancel, reschedule, customer history, payments ---------- */
let pmode = "full";
function billDialog(a) {
  method = "cash"; pmode = "full";
  const d = modal(`<h3>बिल — ${esc(a.customer)}</h3><div class="bill">${a.lines.map(i => `<div class="ln"><span>${esc(i.name)}</span><b>${rs(i.price)}</b></div>`).join("")}<div class="ln tot"><span>एकूण</span><b>${rs(a.total)}</b></div></div>
  <div class="took">लागलेला वेळ: <b>${a.pay_pending ? mins(a.taken || 0) : fmtClock(a.elapsed + (Date.now() - a._t) / 1000)}</b> <small>(अंदाजे ${mins(a.duration)})</small></div>
  <div class="seg" id="pseg"></div>
  <div id="amtbox"><label>भरलेली रक्कम (₹)<input id="paid" type="number" inputmode="numeric" min="0" max="${a.total}" value="${a.total}"></label></div>
  <div class="seg" id="mseg">${mseg()}</div><button type="button" class="ghost wide mini" data-act="showqr" id="qrbtn">${ico.qr} ग्राहकाला पेमेंट QR दाखवा</button><p id="due" class="duehint"></p><p class="err"></p>
  <div class="row"><button class="ghost" data-act="close">मागे</button><button class="go" id="bgo">${ico.check} पूर्ण करा</button></div>`);
  const inp = $("#paid", d); d._a = a;
  d._upd = () => {
    $("#pseg", d).innerHTML = [["full", "पूर्ण भरले"], ["part", "अंशतः"], ["udhari", "पूर्ण उधार"]].map(([k, l]) => `<button type="button" class="${pmode === k ? "on" : ""}" data-act="pmode" data-m="${k}">${l}</button>`).join("");
    $("#amtbox", d).hidden = pmode !== "part"; $("#mseg", d).hidden = pmode === "udhari"; $("#qrbtn", d).hidden = pmode === "udhari";
    d._paid = pmode === "full" ? a.total : pmode === "udhari" ? 0 : Math.max(0, Math.min(a.total, +inp.value || 0));
    const due = a.total - d._paid, e = $("#due", d);
    e.textContent = due ? `बाकी ${rs(due)} उधार म्हणून ${a.customer} यांच्या खात्यात नोंदवले जाईल` : "पूर्ण रक्कम मिळाली";
    e.className = "duehint " + (due ? "warn" : "ok");
  };
  inp.oninput = d._upd; d._upd();
  $("#bgo", d).onclick = async () => { try { await api(`/appointments/${a.id}/complete`, "POST", { paid: d._paid, method }); d.close(); toast("पूर्ण झाले, वेळ व बिल नोंदवले"); refresh(); } catch (x) { $(".err", d).textContent = x.message; } };
}
function cancelDialog(a) {
  const chips = ["न्हावी उपलब्ध नाहीत", "काही अडचण आली", "वेळ जुळत नाही", "दुकान बंद आहे"];
  const d = modal(`<h3>भेट रद्द करा</h3><p class="sub">${esc(a.customer)} यांना कारणासह सूचना जाईल.</p><div class="chipsrow">${chips.map(c => `<button type="button" class="ghost mini" data-act="reason" data-v="${c}">${c}</button>`).join("")}</div><label>कारण<input id="why" maxlength="200" placeholder="कारण लिहा"></label><p class="err"></p>
  <div class="row"><button class="ghost" data-act="close">मागे</button><button class="primary" id="cgo">भेट रद्द करा</button></div>`);
  $("#cgo", d).onclick = async () => { try { await api(`/appointments/${a.id}/cancel`, "POST", { reason: $("#why", d).value }); d.close(); toast("भेट रद्द केली, ग्राहकाला सूचना गेली"); refresh(); } catch (x) { $(".err", d).textContent = x.message; } };
}
async function loadResch(date) {
  const r = await api(`/slots?duration=${rsch.a.duration || 30}&exclude=${rsch.a.id}${date ? "&date=" + date : ""}`);
  Object.assign(rsch, { dates: r.dates, date: r.date, slots: r.slots, note: r.note, time: null }); paintResch();
}
function paintResch() {
  const d = $("#rs"); if (!d) return;
  const keep = $("#rwhy", d)?.value || "", st = d.scrollTop, a = rsch.a;
  d.innerHTML = `<h3>वेळ बदला — ${esc(a.customer)}</h3><p class="sub">लागणारा वेळ: ${mins(a.duration)}</p><p class="hint" style="margin:6px 2px">आधीची वेळ निवडल्यास भेट लवकर होईल आणि जुनी वेळ लगेच मोकळी होईल.</p>${dateChips(rsch.dates, rsch.date, "rdate")}${slotsOrNote(rsch.slots, rsch.time, "rpick", rsch.note)}
  <label>कारण (ऐच्छिक)<input id="rwhy" maxlength="200" value="${esc(keep)}"></label><p class="err"></p><div class="row"><button class="ghost" data-act="close">मागे</button><button class="primary" data-act="rgo" ${rsch.time ? "" : "disabled"}>वेळ बदला</button></div>`;
  d.scrollTop = st;
}
const hline = a => `<div class="hl"><div><b>${esc(a.items.join(", ") || "—")}</b><small>${esc(a.when)}${a.reason ? " — कारण: " + esc(a.reason) : ""}${a.taken ? " — लागला " + mins(a.taken) : ""}</small></div><div class="r"><b>${rs(a.total)}</b>${statusChip(a)}</div></div>`;
async function custHist(id) {
  const h = await api(`/barber/customers/${id}/history`);
  modal(`<h3>${esc(h.name)}</h3><div class="sum"><div><small>उधार बाकी</small><b class="${h.balance > 0 ? "red" : ""}">${rs(h.balance)}</b></div><div><small>एकूण भेटी</small><b>${h.rows.filter(r => r.status === "completed").length}</b></div></div>
  ${h.balance > 0 ? `<button class="go wide" data-act="pay" data-id="${id}" data-bal="${h.balance}" data-name="${esc(h.name)}">रक्कम जमा करा</button>` : ""}
  <h2 class="sec2">भेटी</h2>${h.rows.map(hline).join("") || EMPTY("अजून भेटी नाहीत.")}
  <h2 class="sec2">जमा / उधार नोंदी</h2>${h.payments.map(p => p.kind === "debit" ? `<div class="ln"><span>${esc(p.when)}, उधार नोंद${p.note ? " — " + esc(p.note) : ""}</span><b class="red">+${rs(p.amount)}</b></div>` : `<div class="ln"><span>${esc(p.when)}, ${p.method === "upi" ? "UPI" : "रोख"}${p.settlement ? " (उधार वसुली)" : ""}</span><b>${rs(p.amount)}</b></div>`).join("") || EMPTY("अजून काही नाही.")}
  <div class="row"><button class="ghost" data-act="close">बंद करा</button></div>`);
}
function payDialog(id, bal, name) {
  method = "cash";
  const d = modal(`<h3>रक्कम जमा — ${esc(name)}</h3><p class="sub">उधार बाकी: <b>${rs(bal)}</b></p><label>मिळालेली रक्कम (₹)<input id="amt" type="number" inputmode="numeric" min="1" max="${bal}" value="${bal}"></label><div class="seg" id="mseg">${mseg()}</div><p class="err"></p>
  <div class="row"><button class="ghost" data-act="close">मागे</button><button class="go" id="pgo">${ico.check} जमा करा</button></div>`);
  $("#pgo", d).onclick = async () => { try { await api(`/barber/customers/${id}/payment`, "POST", { amount: +$("#amt", d).value || 0, method }); d.close(); toast("रक्कम जमा झाली"); refresh(); } catch (x) { $(".err", d).textContent = x.message; } };
}

/* ---------- barber: services & prices ---------- */
function servicesView() {
  layout(`<h2 class="hi"><span class="gname">सेवा व पेमेंट QR</span></h2><p class="lead">सेवांची किंमत व वेळ ठरवा आणि ग्राहकांना पैसे देण्यासाठी तुमचा QR जोडा.</p><div id="stats" class="stats two"></div>`,
    `<div id="qrbox"></div><div class="sechead"><h2 class="sec">सेवा</h2><button class="primary" data-act="svAdd">${ico.plus} नवीन सेवा</button></div><div id="svcs">${SKEL}</div>`, nav(BNAV));
  poll(loadServices);
}
async function loadServices() {
  svcs = await api("/barber/services");
  paintQR(await api("/barber/qr/info"));
  stats([[svcs.filter(s => s.is_active).length, "चालू सेवा", "", "emerald"], [svcs.filter(s => !s.is_active).length, "बंद / किंमत बाकी", "", "amber"]]);
  put($("#svcs"), svcs.map((s, i) => `<article style="--c:${PAL[i % 6]}" class="card svcard ${s.is_active ? "" : "dim"}"><div class="top"><div><h3>${esc(s.name)}</h3><div class="meta"><span class="price">${s.price ? rs(s.price) : "किंमत ठरवा"}</span><span>${mins(s.duration_min)}</span></div></div><button class="sw dark" role="switch" aria-checked="${s.is_active}" aria-label="सेवा चालू/बंद" data-act="svToggle" data-id="${s.id}" data-on="${s.is_active ? 0 : 1}"></button></div>
  <div class="acts"><button class="ghost mini" data-act="svEdit" data-id="${s.id}">किंमत / वेळ बदला</button><button class="ghost mini danger" data-act="svDel" data-id="${s.id}">हटवा</button></div></article>`).join("") || EMPTY("अजून सेवा नाहीत."));
}

/* ---------- barber: payment QR (JPG / PNG / one-page PDF) + UPI id ---------- */
function paintQR(q) {
  const el = $("#qrbox"); if (!el) return; barberQR = q;
  const set = q.has_qr || q.upi_id;
  el.innerHTML = `<article class="card qrcard"><div class="top"><h3>पेमेंट QR (PhonePe / GPay / Paytm)</h3><span class="chip ${set ? "ok" : "warn"}">${set ? "जोडला आहे" : "जोडलेला नाही"}</span></div>
  ${q.has_qr ? `<img class="qrprev" src="/api/barber/qr?v=${q.updated}" alt="पेमेंट QR">` : `<p class="sub">तुमचा PhonePe / GPay / Paytm चा QR (JPG, PNG किंवा १ पानी PDF) जोडा. ग्राहक त्यावरून थेट त्यांच्या UPI ॲपमध्ये पैसे देऊ शकतील.</p>`}
  ${q.upi_id ? `<div class="code">UPI ID: <b>${esc(q.upi_id)}</b>${q.upi_name ? `<br><small>${esc(q.upi_name)}</small>` : ""}</div>` : q.has_qr ? `<p class="hint">QR मधून UPI ID वाचता आला नाही. "UPI ID टाका" दाबून तो स्वतः टाका, म्हणजे ग्राहकाचे UPI ॲप थेट उघडेल.</p>` : ""}
  <div class="acts three"><button class="gold mini" data-act="qrPick">${ico.qr} ${q.has_qr ? "QR बदला" : "QR जोडा"}</button><button class="ghost mini" data-act="upiEdit">UPI ID ${q.upi_id ? "बदला" : "टाका"}</button>${set ? `<button class="ghost mini danger" data-act="qrDel">हटवा</button>` : ""}</div>
  <input type="file" id="qrfile" accept="image/jpeg,image/png,application/pdf" hidden></article>`;
  $("#qrfile").onchange = e => uploadQR(e.target.files[0]);
}
const fileB64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = () => no(new Error("फाईल वाचता आली नाही")); r.readAsDataURL(f); });
function shrink(f) {  // photos are downsized in the browser so uploads stay small and fast
  return new Promise((ok, no) => {
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => { const k = Math.min(1, 1400 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", .9).split(",")[1]); };
    img.onerror = () => no(new Error("फोटो वाचता आला नाही, JPG किंवा PNG निवडा"));
    img.src = url;
  });
}
async function uploadQR(f) {
  if (!f) return;
  if (f.size > 15e6 || (f.type === "application/pdf" && f.size > 4e6)) return toast("फाईल खूप मोठी आहे (PDF ४ MB पेक्षा लहान असावी)", true);
  await run(async () => {
    const data = f.type === "application/pdf" ? await fileB64(f) : await shrink(f);
    const r = await api("/barber/qr", "POST", { filename: f.name, data });
    toast(r.decoded ? "QR जोडला, UPI ID: " + r.upi_id : r.upi_id ? "QR बदलला (UPI ID तोच ठेवला)" : "QR जोडला. UPI ID वाचता आला नाही, तो स्वतः टाका");
    refresh();
  });
}

/* ---------- customer pays by UPI, then tells the barber; barber confirms ---------- */
const UPI_APPS = [["phonepe://pay", "PhonePe"], ["tez://upi/pay", "Google Pay"], ["paytmmp://pay", "Paytm"]];
const upiUrl = (scheme, i, amt) => `${scheme}?pa=${encodeURIComponent(i.upi_id)}&pn=${encodeURIComponent(i.upi_name || i.name || "Raj Faded Studio")}&am=${(+amt || 0).toFixed(2)}&cu=INR&tn=${encodeURIComponent("Raj Faded Studio")}`;
async function custPay(bid, name, due) {
  const i = await api(`/barbers/${bid}/pay-info`), phone = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
  const d = modal(`<h3>पैसे भरा — ${esc(name)}</h3><p class="sub">बाकी रक्कम: <b>${rs(due)}</b></p>
  <label>किती रक्कम भरणार (₹)<input id="pamt" type="number" inputmode="numeric" min="1" max="${due}" value="${due}"></label>
  <div id="upilinks" class="upigrid"></div>
  ${i.has_qr ? `<p class="hint" style="text-align:center">किंवा दुसऱ्या फोनवरून हा QR स्कॅन करा</p><img class="qrbig" src="/api/barbers/${bid}/qr?v=${i.updated}" alt="पेमेंट QR">` : ""}
  ${!i.upi_id && !i.has_qr ? `<p class="empty">या न्हाव्याने अजून पेमेंट QR जोडलेला नाही. रोख द्या किंवा त्यांच्याशी बोला.</p>` : ""}
  <h2 class="sec2">पैसे भरल्यानंतर</h2><p class="sub">UPI ॲपमध्ये पैसे गेल्यावर खाली कळवा. न्हावी तपासून पुष्टी देतील आणि तुम्हाला पावती मिळेल.</p>
  <label>UTR / व्यवहार क्रमांक (ऐच्छिक)<input id="putr" maxlength="30" autocapitalize="characters" placeholder="उदा. 412345678901"></label><p class="err"></p>
  <div class="row"><button class="ghost" data-act="close">मागे</button><button class="primary" id="pgo2">मी पैसे दिले</button></div>`);
  const amt = $("#pamt", d);
  const paint = () => {
    const a = Math.max(1, Math.min(due, +amt.value || 0));
    $("#upilinks", d).innerHTML = i.upi_id ? (phone ? `<a class="gold" href="${upiUrl("upi://pay", i, a)}">${ico.qr} ${rs(a)} UPI ॲपने द्या</a>${UPI_APPS.map(([sc, l]) => `<a class="ghost mini" href="${upiUrl(sc, i, a)}">${l}</a>`).join("")}` : `<p class="hint" style="grid-column:1/-1">UPI ॲप थेट उघडण्यासाठी हे पान मोबाईलवर उघडा किंवा खालील QR स्कॅन करा.</p>`) + `<button type="button" class="ghost mini" style="grid-column:1/-1" data-act="copy" data-v="${esc(i.upi_id)}">UPI ID कॉपी करा: ${esc(i.upi_id)}</button>` : "";
  };
  amt.oninput = paint; paint();
  $("#pgo2", d).onclick = async () => {
    try { await api("/pay/claim", "POST", { barber_id: +bid, amount: +amt.value || 0, utr: $("#putr", d).value.trim() || null }); d.close(); toast("कळवले! न्हावी तपासून पुष्टी देतील, तुम्हाला सूचना मिळेल"); refresh(); }
    catch (x) { $(".err", d).textContent = x.message; }
  };
}
const claimCard = c => `<article class="card"><div class="top"><div class="id"><span class="av" style="${avs(c.customer)}">${ini(c.customer)}</span><div><h3>${esc(c.customer)}</h3><p class="sub">${esc(c.when)}</p></div></div><b class="amt">${rs(c.amount)}</b></div>
  <p class="lines">ग्राहकाने UPI ने भरल्याचे कळवले${c.utr ? " — UTR: " + esc(c.utr) : ""}. तुमच्या UPI ॲपमध्ये रक्कम आल्याची खात्री करा.</p>
  <div class="row"><button class="go" data-act="cconfirm" data-id="${c.id}">${ico.check} मिळाले</button><button class="ghost danger" data-act="creject" data-id="${c.id}">मिळाले नाही</button></div></article>`;
const claimRow = x => `<article class="card"><div class="top"><div><h3>${esc(x.barber)}</h3><p class="sub">${esc(x.when)}${x.utr ? " — UTR " + esc(x.utr) : ""}</p>${x.status === "confirmed" ? `<p class="sub">पावती क्र. ${esc(x.receipt)}</p>` : ""}</div><div class="chips"><b class="amt">${rs(x.amount)}</b>${x.status === "confirmed" ? `<span class="chip ok">पुष्टी झाली ✓</span>` : x.status === "pending" ? `<span class="chip warn">पडताळणी बाकी</span>` : `<span class="chip off">मिळाले नाही</span>`}</div></div></article>`;

/* ---------- barber: udhari ledger (customer-wise) ---------- */
let ufilter = "owe";
function udhariView() {
  layout(`<h2 class="hi"><span class="gname">उधार खाते</span></h2><p class="lead">कोणाकडे किती रक्कम बाकी आहे ते ग्राहकानुसार येथे दिसते.</p><div id="stats" class="stats two"></div>`,
    `<div class="tabs" id="uf"></div><div id="ud" style="margin-top:6px">${SKEL}</div>`, nav(BNAV));
  poll(loadUdhari);
}
async function loadUdhari() {
  const d = await api("/barber/udhari");
  stats([[d.total, "एकूण उधार बाकी", "₹", "rose"], [d.count, "उधार असलेले ग्राहक", "", "amber"]]);
  $("#uf").innerHTML = [["owe", "उधार असलेले"], ["all", "सर्व ग्राहक"]].map(([k, l]) => `<button class="${ufilter === k ? "on" : ""}" data-act="ufilter" data-f="${k}">${l}</button>`).join("");
  const rows = d.customers.filter(c => ufilter === "all" || c.balance > 0);
  put($("#ud"), rows.map(c => `<article class="card ${c.balance > 0 ? "owe" : ""}"><div class="top"><div class="id"><span class="av" style="${avs(c.name)}">${ini(c.name)}</span><div><h3>${esc(c.name)}</h3><p class="sub">${esc(c.mobile || "")}</p>${c.last ? `<p class="sub">शेवटची भेट: ${esc(c.last)}</p>` : ""}</div></div><div class="owed">${c.balance > 0 ? `<b class="due">${rs(c.balance)}</b><small>बाकी</small>` : `<span class="chip ok">बाकी नाही</span>`}</div></div>
  <div class="acts three"><button class="ghost mini" data-act="custHist" data-id="${c.id}">इतिहास</button>${c.balance > 0 ? `<button class="go mini" data-act="pay" data-id="${c.id}" data-bal="${c.balance}" data-name="${esc(c.name)}">रक्कम जमा</button>` : ""}<button class="ghost mini" data-act="udhariAdd" data-id="${c.id}" data-name="${esc(c.name)}">उधार जोडा</button></div></article>`).join("") || EMPTY(ufilter === "owe" ? "कोणाकडेही उधार बाकी नाही." : "अजून ग्राहक नाहीत."));
}

/* ---------- barber: history & tracking ---------- */
function historyView() {
  layout(`<h2 class="hi"><span class="gname">इतिहास व हिशोब</span></h2><p class="lead">किती ग्राहक झाले, किती पैसे मिळाले आणि किती उधार आहे.</p><div id="stats" class="stats four"></div>`,
    `<div class="tabs" id="rng"></div><div id="hist" style="margin-top:6px">${SKEL}</div>`, nav(BNAV));
  poll(loadHistory);
}
async function loadHistory() {
  const d = await api("/barber/history?range=" + hrange), s = d.summary;
  $("#rng").innerHTML = [["today", "आज"], ["week", "७ दिवस"], ["all", "सर्व"]].map(([k, l]) => `<button class="${hrange === k ? "on" : ""}" data-act="range" data-r="${k}">${l}</button>`).join("");
  stats([[s.done, "पूर्ण झालेले", "", "violet"], [s.billed, "एकूण बिल", "₹", "sky"], [s.collected, "जमा", "₹", "emerald"], [s.outstanding, "एकूण उधार", "₹", "rose"]]);
  put($("#hist"), (s.avg_min ? `<div class="meta"><span>सरासरी लागलेला वेळ ${mins(s.avg_min)}</span></div>` : "") + d.rows.map(a => `<article class="card"><div class="top"><div class="id"><span class="av" style="${avs(a.customer)}">${ini(a.customer)}</span><div><h3>${esc(a.customer)}</h3><p class="sub">${esc(a.when)}</p></div></div>${statusChip(a)}</div><p class="lines">${esc(a.items.join(", "))}</p>${a.status !== "completed" ? `<p class="sub">कारण: ${esc(a.reason || "—")}</p>` : `<div class="meta"><span>${rs(a.total)}</span><span>भरले ${rs(a.paid)}</span>${a.taken ? `<span>लागला ${mins(a.taken)}</span>` : ""}<span>अंदाजे ${mins(a.duration)}</span></div>`}</article>`).join("") || EMPTY("या कालावधीत काहीही नाही."));
}

/* ---------- customer: home + booking ---------- */
function customerView() {
  layout(`<h2 class="hi">नमस्कार,<br><span class="gname">${esc(me.name)}</span></h2><p class="lead">तुमच्या आवडत्या न्हाव्याकडे सेवा निवडा आणि रांगेत सामील व्हा किंवा वेळ आरक्षित करा.</p><div id="mine"></div><div id="stats" class="stats two"></div>`,
    `<h2 class="sec">न्हावी निवडा</h2><div id="barbers">${SKEL}</div>`, nav(CNAV));
  poll(async () => {
    const [m, b] = await Promise.all([api("/my/appointments"), api("/barbers")]);
    if (!$("#mine")) return;
    stats([[b.filter(x => x.is_available).length, "उपलब्ध न्हावी", "", "emerald"], [b.reduce((s, x) => s + x.queue, 0), "रांगेत एकूण", "", "amber"]]);
    put($("#mine"), m.map(mineCard).join(""));
    const has = m.length > 0;
    shops = b;
    put($("#barbers"), (has ? `<p class="hint">नवीन बुकिंगसाठी आधी सध्याची भेट रद्द करा.</p>` : "") + (b.map(x => bcard(x, has)).join("") || EMPTY("तुमच्या न्हाव्याचा QR फोनच्या कॅमेऱ्याने स्कॅन करा, म्हणजे ते येथे दिसतील.")));
  });
}
const mineCard = a => a.status === "in_progress" ? `<article class="card mine run"><div class="qring">${ico.today}</div><div class="mt"><p class="k">${esc(a.barber)} यांच्याकडे</p><p class="big">तुमची सेवा सुरू आहे</p><p class="k">${esc(a.items.join(", "))}</p><div class="meta dk"><span>${rs(a.total)}</span><span>अंदाजे ${mins(a.duration)}</span><span>सुरू होऊन <b class="tmr" data-s="${a.elapsed}" data-t="${Date.now()}">${fmtClock(a.elapsed)}</b></span></div></div></article>` : `<article class="card mine"><div class="qring">${a.kind === "queue" ? `<b>${a.pos}</b>` : ico.today}</div><div class="mt"><p class="k">${esc(a.barber)} यांच्याकडे तुमची भेट</p><p class="big">${a.kind === "queue" ? (a.pos === 1 ? "तुम्ही पुढचे आहात" : "रांगेत तुमचा क्रमांक") : fmtT(a.time) + "<br><span class='k'>" + fmtD(a.date) + "</span>"}</p><p class="k">${esc(a.items.join(", "))}</p>
  ${a.priority ? `<p class="k"><b>तुम्हाला पहिले प्राधान्य आहे</b></p>` : a.missed ? `<p class="k"><b>दुकान बंद आहे. उघडताच तुम्हाला पहिले प्राधान्य मिळेल.</b></p>` : ""}<div class="meta dk"><span>${rs(a.total)}</span><span>${mins(a.duration)}</span>${a.kind === "queue" && a.wait ? `<span>अंदाजे प्रतीक्षा ${mins(a.wait)}</span>` : ""}${a.delay >= 5 ? `<span>अंदाजे ${fmtT(a.eta)} (${a.delay} मि. उशीर)</span>` : ""}</div>${a.kind === "slot" ? `<p class="k">ठरलेल्या वेळेनंतर १५ मिनिटांत सेवा सुरू न झाल्यास भेट कालबाह्य होईल.</p>` : ""}<div class="mrow"><button class="light mini" data-act="cancel" data-id="${a.id}">भेट रद्द करा</button>${a.kind === "slot" ? `<button class="light mini" data-act="preq" data-id="${a.id}">लवकर यायचे आहे?</button>` : ""}</div></div></article>`;
const bcard = (x, has) => `<article class="card"><div class="top"><div class="id"><span class="av" style="${avs(x.name)}">${ini(x.name)}<i class="dot ${x.is_available ? "on" : ""}"></i></span><div><h3>${esc(x.name)}</h3><p class="sub">${x.shop_open ? "दुकान उघडे" : "दुकान बंद"} · ${fmtT(x.open_time)} ते ${fmtT(x.close_time)}</p><p class="sub">रांगेत ${x.queue} जण</p>${x.wait ? `<p class="sub">अंदाजे प्रतीक्षा ${mins(x.wait)}</p>` : ""}${x.lunch_start ? `<p class="sub">${x.on_lunch ? "सध्या जेवणाची वेळ" : "जेवण"}: ${fmtT(x.lunch_start)} – ${fmtT(x.lunch_end)}</p>` : ""}</div></div><span class="chip ${x.is_available ? "ok live" : "off"}">${x.is_available ? "उपलब्ध" : "अनुपलब्ध"}</span></div>
  ${x.today_note ? `<p class="hint">${esc(x.today_note)}. पुढच्या दिवसाची वेळ आरक्षित करता येईल.</p>` : ""}<div class="row"><button class="gold" data-act="book" data-id="${x.id}" data-name="${esc(x.name)}" ${!has && x.services ? "" : "disabled"}>सेवा निवडा व बुक करा</button></div>${x.services ? "" : `<p class="hint">या न्हाव्याने अजून सेवा ठरवलेल्या नाहीत.</p>`}</article>`;

async function openBook(d) {
  const list = await api(`/barbers/${d.id}/services`);
  const canQueue = !!shops.find(x => x.id === +d.id)?.is_available;
  bk = { id: +d.id, name: d.name, list, sel: new Set(), canQueue, mode: canQueue ? "queue" : "slot", date: null, time: null, dates: [], slots: null };
  modal("", "bk"); paintBook();
}
const bkTot = () => { const s = bk.list.filter(x => bk.sel.has(x.id)); return { n: s.length, price: s.reduce((a, x) => a + x.price, 0), dur: s.reduce((a, x) => a + x.duration_min, 0) }; };
function paintBook() {
  const d = $("#bk"); if (!d) return;
  const t = bkTot(), st = d.scrollTop, slotMode = bk.mode === "slot";
  d.innerHTML = `<h3>${esc(bk.name)} — बुकिंग</h3><p class="sub" style="margin:4px 0 10px">सेवा निवडा (एकापेक्षा जास्त चालतील)</p>
  <div class="svlist">${bk.list.map((s, i) => `<button type="button" style="--c:${PAL[i % 6]}" class="svc ${bk.sel.has(s.id) ? "on" : ""}" data-act="svc" data-id="${s.id}"><span class="tick">${ico.check}</span><span class="nm">${esc(s.name)}<small>${mins(s.duration_min)}</small></span><b>${rs(s.price)}</b></button>`).join("") || EMPTY("सेवा उपलब्ध नाहीत.")}</div>
  <div class="sum"><div><small>एकूण किंमत</small><b>${rs(t.price)}</b></div><div><small>लागणारा वेळ</small><b>${t.dur ? mins(t.dur) : "—"}</b></div></div>
  <div class="seg"><button type="button" class="${slotMode ? "" : "on"}" data-act="bmode" data-mode="queue" ${bk.canQueue ? "" : "disabled"}>रांगेत सामील व्हा</button><button type="button" class="${slotMode ? "on" : ""}" data-act="bmode" data-mode="slot">वेळ आरक्षित करा</button></div>
  ${slotMode ? (t.n ? (bk.slots ? dateChips(bk.dates, bk.date, "bdate") + slotsOrNote(bk.slots, bk.time, "bpick", bk.note) : `<div class="card skel"></div>`) : `<p class="hint">आधी सेवा निवडा, म्हणजे योग्य वेळा दिसतील.</p>`) : ""}
  <p class="err"></p><div class="row"><button class="ghost" data-act="close">मागे</button><button class="gold" data-act="bgo" ${t.n && (!slotMode || bk.time) ? "" : "disabled"}>${slotMode ? "वेळ आरक्षित करा" : "रांगेत सामील व्हा"}</button></div>`;
  d.scrollTop = st;
}
async function loadBkSlots(date) {
  const t = bkTot(); if (!t.n) return paintBook();
  bk.slots = null; paintBook();
  const r = await api(`/slots?barber_id=${bk.id}&duration=${t.dur}${date ? "&date=" + date : ""}`);
  Object.assign(bk, { dates: r.dates, date: r.date, slots: r.slots, note: r.note, time: null }); paintBook();
}

/* ---------- customer: history ---------- */
function custHistoryView() {
  layout(`<h2 class="hi"><span class="gname">माझा इतिहास</span></h2><p class="lead">तुमच्या सर्व भेटी, खर्च आणि बाकी रक्कम येथे दिसते.</p><div id="stats" class="stats"></div>`, `<div id="credits"></div><div id="claims"></div><div id="hist">${SKEL}</div>`, nav(CNAV));
  poll(async () => {
    const [d, cl] = await Promise.all([api("/my/history"), api("/my/claims")]), s = d.summary;
    stats([[s.done, "पूर्ण भेटी", "", "violet"], [s.spent, "एकूण खर्च", "₹", "sky"], [s.due, "बाकी उधार", "₹", "rose"]]);
    put($("#credits"), d.credits.map(c => `<article class="card owe"><div class="top"><div><h3>${esc(c.barber)}</h3><p class="sub">यांचे तुमच्याकडे बाकी</p></div><b class="due">${rs(c.due)}</b></div>${c.pending ? `<p class="hint">पडताळणी बाकी: ${rs(c.pending)}</p>` : ""}<div class="row"><button class="gold" data-act="payUpi" data-bid="${c.barber_id}" data-name="${esc(c.barber)}" data-due="${c.due - c.pending}" ${c.due - c.pending > 0 ? "" : "disabled"}>${ico.qr} UPI ने पैसे भरा</button></div></article>`).join(""));
    put($("#claims"), cl.length ? `<h2 class="sec">माझे पेमेंट</h2>${cl.map(claimRow).join("")}` : "");
    put($("#hist"), (d.rows.length ? `<h2 class="sec">भेटी</h2>` : "") + (d.rows.map(a => `<article class="card"><div class="top"><div><h3>${esc(a.barber)}</h3><p class="sub">${esc(a.when)}</p></div>${statusChip(a)}</div><p class="lines">${esc(a.items.join(", "))}</p>${a.status !== "completed" ? `<p class="sub">कारण: ${esc(a.reason || "तुम्ही रद्द केली")}</p>` : `<div class="meta"><span>${rs(a.total)}</span><span>भरले ${rs(a.paid)}</span>${a.taken ? `<span>लागला ${mins(a.taken)}</span>` : ""}</div>`}</article>`).join("") || EMPTY("अजून कोणतीही भेट नाही.")));
  });
}

/* ---------- actions ---------- */
const acts = {
  lunch: lunchDialog,
  prepone: d => run(async () => { await api(`/appointments/${d.id}/prepone`, "POST", { date: d.date, time: d.time, reason: "लवकर वेळ मिळाली" }); toast("भेट आधी घेतली, जुनी वेळ मोकळी झाली, ग्राहकाला कळवले"); refresh(); }),
  preq: d => run(async () => { await api(`/appointments/${d.id}/prepone-request`, "POST", {}); toast("न्हाव्याला कळवले. वेळ मोकळी असेल तर ते भेट आधी घेतील"); }),
  nRead: d => run(async () => { await api(`/notifications/${d.id}/read`, "POST", {}); await nRefresh(); }),
  nReadAll: () => run(async () => { await api("/notifications/read", "POST", {}); await nRefresh(); }),
  nDel: d => run(async () => { await api(`/notifications/${d.id}`, "DELETE"); await nRefresh(); }),
  nClear: () => { if (confirm("सर्व सूचना साफ करायच्या का?")) run(async () => { await api("/notifications", "DELETE"); await nRefresh(); }); },
  qrPick: () => $("#qrfile")?.click(),
  joinqr: () => run(async () => { const q = await getJoinQR(); modal(`<h3>ग्राहक नोंदणी QR</h3>${joinHtml(q)}<div class="row"><button class="ghost" data-act="close">बंद करा</button></div>`); }),
  shopOpen: () => run(() => shopCall("open", "दुकान उघडले")),
  shopClose: () => { if (confirm("दुकान बंद करायचे का? सुरू असलेली सेवा पूर्ण नोंदवली जाईल.")) run(() => shopCall("close", "दुकान बंद केले")); },
  shopOff: () => { if (confirm("आज सुट्टी नोंदवायची का? आजच्या बुकिंग असलेल्या ग्राहकांना कळवले जाईल.")) run(() => shopCall("close", "आज सुट्टी नोंदवली")); },
  shopHours: hoursDialog,
  cEdit: d => { const p = people.find(x => x.id == d.id); ask("बदल करा", [F.name(p.name), F.mobile(p.mobile || "")], "जतन करा", async v => { await api(`${d.base}/${d.id}`, "PATCH", v); refresh(); }); },
  cPass: d => ask("नवीन पासवर्ड (ग्राहकाला टाकायला द्या)", [{ name: "password", label: "नवीन पासवर्ड", value: "", attrs: 'required type="password" minlength="6" maxlength="64" autocomplete="new-password"' }], "जतन करा", async v => { await api(`${d.base}/${d.id}`, "PATCH", v); toast("पासवर्ड बदलला"); refresh(); }),
  upiEdit: () => ask("UPI ID", [{ name: "upi_id", label: "UPI ID (उदा. name@ybl)", value: barberQR?.upi_id || "", attrs: 'required autocapitalize="none" maxlength="100"' }, { name: "upi_name", label: "नाव (ऐच्छिक)", value: barberQR?.upi_name || "", attrs: 'maxlength="80"' }], "जतन करा", async v => { await api("/barber/upi", "PUT", { upi_id: v.upi_id, upi_name: v.upi_name || null }); toast("UPI ID जतन केला"); refresh(); }),
  qrDel: () => { if (confirm("पेमेंट QR व UPI ID हटवायचे का?")) run(async () => { await api("/barber/qr", "DELETE"); refresh(); }); },
  showqr: () => run(async () => {
    const q = await api("/barber/qr/info"); if (!q.has_qr) return toast("आधी 'सेवा' पानावर पेमेंट QR जोडा", true);
    const amt = $("dialog[open]")?._paid || 0;
    modal(`<h3>पेमेंट QR</h3>${amt ? `<p class="bigamt">${rs(amt)}</p>` : ""}<img class="qrbig" src="/api/barber/qr?v=${q.updated}" alt="पेमेंट QR">${q.upi_id ? `<p class="sub" style="text-align:center">UPI ID: ${esc(q.upi_id)}</p>` : ""}<div class="row"><button class="ghost" data-act="close">बंद करा</button></div>`);
  }),
  payUpi: d => run(() => custPay(d.bid, d.name, +d.due)),
  cconfirm: (d, b) => run(async () => { const r = await api(`/barber/claims/${d.id}/confirm`, "POST", {}); await leave(b); toast("पेमेंट नोंदवले, ग्राहकाला पावती " + r.receipt + " गेली"); refresh(); }),
  creject: (d, b) => { if (confirm("हे पेमेंट मिळाले नाही असे नोंदवायचे का?")) run(async () => { await api(`/barber/claims/${d.id}/reject`, "POST", {}); await leave(b); toast("ग्राहकाला कळवले"); refresh(); }); },
  eye: (d, b) => { const i = b.parentElement.querySelector("input"), show = i.type === "password"; i.type = show ? "text" : "password"; b.innerHTML = show ? ico.eyeoff : ico.eye; b.setAttribute("aria-label", show ? "पासवर्ड लपवा" : "पासवर्ड दाखवा"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); },
  install: async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice.catch(() => {}); deferredInstall = null; paintInstall(); },
  logout: () => run(async () => { await api("/logout", "POST"); me = null; stopNotif(); go("/login", true); }),
  close: () => $("dialog[open]:last-of-type")?.close(),
  copy: d => navigator.clipboard?.writeText(d.v).then(() => toast("कोड कॉपी झाला")),
  bell: bellDialog,
  perm: () => Notification.requestPermission().then(p => { toast(p === "granted" ? "फोन सूचना चालू झाल्या" : "सूचना बंद आहेत", p !== "granted"); $("dialog[open]")?.close(); }),
  pAdd: d => ask(`नवीन ${NOUN[d.base]}`, [F.name(""), F.user("")], "जोडा", async v => { await api(d.base, "POST", v); refresh(); }),
  pEdit: d => { const p = people.find(x => x.id == d.id); ask("बदल करा", [F.name(p.name), F.user(p.username)], "जतन करा", async v => { await api(`${d.base}/${d.id}`, "PATCH", v); refresh(); }); },
  pToggle: d => run(async () => { await api(`${d.base}/${d.id}`, "PATCH", { is_active: d.on === "1" }); refresh(); }),
  pCode: d => { if (d.reg === "1" && !confirm("पासवर्ड रीसेट करायचा? जुना पासवर्ड बंद होईल आणि नवीन नोंदणी कोड मिळेल.")) return; run(async () => { await api(`${d.base}/${d.id}/code`, "POST"); refresh(); }); },
  pDel: (d, b) => { if (confirm("हे कायमचे हटवायचे का? त्यांच्या सर्व भेटी व हिशोबही हटतील.")) run(async () => { await api(`${d.base}/${d.id}`, "DELETE"); await leave(b); refresh(); }); },
  avail: () => run(async () => { const r = await api("/barber/availability", "PATCH", { is_available: !me.is_available }); me.is_available = r.is_available; paintAvail(); }),
  start: d => run(async () => { await api(`/appointments/${d.id}/start`, "POST", {}); toast("भेट स्वीकारली, वेळ मोजला जात आहे"); refresh(); }),
  done: d => billDialog(byId[d.id]),
  pmode: d => { pmode = d.m; const dl = $("dialog[open]"); if (!dl) return; const i = $("#paid", dl); if (d.m === "part" && i && +i.value === dl._a.total) { i.value = ""; setTimeout(() => i.focus(), 50); } dl._upd(); },
  ufilter: d => { ufilter = d.f; refresh(); },
  udhariAdd: d => ask(`उधार नोंदवा — ${esc(d.name)}`, [{ name: "amount", label: "उधार रक्कम (₹)", value: "", attrs: "required type=number inputmode=numeric min=1 max=1000000" }, { name: "note", label: "कारण / टीप (ऐच्छिक)", value: "", attrs: 'maxlength="100"' }], "नोंदवा", async v => { await api(`/barber/customers/${d.id}/udhari`, "POST", { amount: +v.amount, note: v.note || null }); toast("उधार नोंदवले"); refresh(); }),
  bcancel: d => cancelDialog(byId[d.id]),
  reason: d => { const i = $("dialog[open] #why"); if (i) { i.value = d.v; i.focus(); } },
  method: d => { method = d.m; const s = $("dialog[open] #mseg"); if (s) s.innerHTML = mseg(); },
  cancel: (d, b) => { if (confirm("ही भेट रद्द करायची का?")) run(async () => { await api(`/appointments/${d.id}/cancel`, "POST", {}); await leave(b); refresh(); }); },
  resch: d => run(async () => { rsch = { a: byId[d.id] }; modal("", "rs"); await loadResch(); }),
  rdate: d => run(() => loadResch(d.date)),
  rpick: d => { rsch.time = d.time; paintResch(); },
  rgo: () => run(async () => { try { await api(`/appointments/${rsch.a.id}/reschedule`, "POST", { date: rsch.date, time: rsch.time, reason: $("#rwhy").value }); $("#rs").close(); toast("वेळ बदलली, ग्राहकाला सूचना गेली"); refresh(); } catch (e) { toast(e.message, true); await loadResch(rsch.date); } }),
  custHist: d => run(() => custHist(d.id)),
  pay: d => { $("dialog[open]")?.close(); payDialog(d.id, +d.bal, d.name); },
  range: d => { hrange = d.r; refresh(); },
  svAdd: () => ask("नवीन सेवा", [F.sname(""), F.price(""), F.dur(30)], "जोडा", async v => { await api("/barber/services", "POST", { name: v.name, price: +v.price, duration_min: +v.duration_min }); refresh(); }),
  svEdit: d => { const s = svcs.find(x => x.id == d.id); ask("सेवा बदला", [F.sname(s.name), F.price(s.price || ""), F.dur(s.duration_min)], "जतन करा", async v => { await api(`/barber/services/${d.id}`, "PATCH", { name: v.name, price: +v.price, duration_min: +v.duration_min }); refresh(); }); },
  svToggle: d => run(async () => { await api(`/barber/services/${d.id}`, "PATCH", { is_active: d.on === "1" }); refresh(); }),
  svDel: d => { if (confirm("ही सेवा हटवायची का?")) run(async () => { await api(`/barber/services/${d.id}`, "DELETE"); refresh(); }); },
  book: d => run(() => openBook(d)),
  svc: d => { const id = +d.id; bk.sel.has(id) ? bk.sel.delete(id) : bk.sel.add(id); bk.time = null; bk.mode === "slot" ? run(() => loadBkSlots(bk.date)) : paintBook(); },
  bmode: d => { bk.mode = d.mode; bk.time = null; d.mode === "slot" ? run(() => loadBkSlots(bk.date)) : paintBook(); },
  bdate: d => run(() => loadBkSlots(d.date)),
  bpick: d => { bk.time = d.time; paintBook(); },
  bgo: () => run(async () => {
    const slot = bk.mode === "slot";
    try { await api("/appointments", "POST", { barber_id: bk.id, service_ids: [...bk.sel], kind: slot ? "slot" : "queue", date: slot ? bk.date : null, time: slot ? bk.time : null }); $("#bk").close(); toast(slot ? "वेळ आरक्षित झाली" : "तुम्ही रांगेत सामील झालात"); refresh(); }
    catch (e) { toast(e.message, true); if (slot) await loadBkSlots(bk.date); }
  }),
};
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-link]");
  if (a) { e.preventDefault(); if (a.getAttribute("href") !== location.pathname) go(a.getAttribute("href")); return; }
  const b = e.target.closest("[data-act]"); if (b && acts[b.dataset.act]) acts[b.dataset.act](b.dataset, b);
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
(async () => { try { me = await api("/me"); } catch {} route(); })();
