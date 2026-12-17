"use strict";
const APP = "सलून बुकिंग";
const $ = (s, e = document) => e.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const ini = n => esc(Array.from(n || "?")[0]);
const NOUN = { "/admin/barbers": "न्हावी", "/barber/customers": "ग्राहक" };
const SKEL = '<div class="card skel"></div><div class="card skel"></div>';
const ico = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  today: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  users: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17 14.3c2.6.1 4.2 1.6 4.7 4.2"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};
let me = null, timer = null, reload = async () => {}, people = [], slotCtx = null;

const per = h => h < 12 ? "सकाळी" : h < 16 ? "दुपारी" : h < 20 ? "सायंकाळी" : "रात्री";
const tparts = t => { const [h, m] = t.split(":").map(Number); return [per(h), `${h % 12 || 12}:${String(m).padStart(2, "0")}`]; };
const fmtT = t => tparts(t).join(" ");
const fmtD = iso => new Date(iso + "T00:00:00").toLocaleDateString("mr-IN", { weekday: "short", day: "numeric", month: "short" });

async function api(p, m = "GET", b) {
  let r;
  try { r = await fetch("/api" + p, { method: m, headers: b ? { "Content-Type": "application/json" } : {}, body: b ? JSON.stringify(b) : undefined }); }
  catch { throw new Error("इंटरनेट कनेक्शन तपासा"); }
  const d = await r.json().catch(() => null);
  if (r.status === 401 && me) { me = null; authView(); }
  if (!r.ok) throw new Error(typeof d?.detail === "string" ? d.detail : "काहीतरी चुकले, पुन्हा प्रयत्न करा");
  return d;
}
function toast(m, bad) { const t = document.createElement("div"); t.className = "toast" + (bad ? " bad" : ""); t.textContent = (bad ? "" : "✓ ") + m; document.body.append(t); setTimeout(() => t.remove(), 3200); }
const run = async f => { try { await f(); } catch (e) { toast(e.message, true); } };
const refresh = () => reload().catch(() => {});
// entrance animation plays only when a list first appears, not on every 5-second refresh
function put(el, html) { const fresh = el.dataset.p !== "1"; el.dataset.p = html.trim() ? "1" : "0"; el.classList.toggle("fresh", fresh); el.innerHTML = html; }
function count(b, n) {
  if (!n || matchMedia("(prefers-reduced-motion:reduce)").matches) { b.textContent = n; return; }
  const t0 = performance.now(), f = t => { const k = Math.min(1, (t - t0) / 700); b.textContent = Math.round(n * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}
function stats(items) {
  const el = $("#stats"); if (!el) return;
  const first = !el.dataset.p; el.dataset.p = 1;
  el.innerHTML = items.map(([n, l]) => `<div class="stat"><b data-n="${n}">${first ? 0 : n}</b><span>${l}</span></div>`).join("");
  if (first) el.querySelectorAll("b").forEach(b => count(b, +b.dataset.n));
}
const leave = async b => { const c = b?.closest(".card"); if (c) { c.classList.add("out"); await new Promise(r => setTimeout(r, 260)); } };
function poll(fn) { clearInterval(timer); reload = fn; fn().catch(e => toast(e.message, true)); timer = setInterval(() => { if (!document.hidden) fn().catch(() => {}); }, 5000); }
document.addEventListener("visibilitychange", () => { if (!document.hidden && me) refresh(); });

function layout(hero, body, nav = "") {
  $("#app").className = nav ? "hasnav" : "";
  $("#app").innerHTML = `<header class="hdr"><div class="pole"></div><div class="bar wrap"><div class="brand"><i class="mark"></i>${APP}</div><button class="link" data-act="logout">बाहेर पडा</button></div></header><section class="hero2"><div class="wrap">${hero}</div></section><main class="wrap">${body}</main>${nav}`;
}
function modal(html) { const d = document.createElement("dialog"); d.innerHTML = html; document.body.append(d); d.addEventListener("close", () => d.remove()); d.showModal(); return d; }
function ask(title, fields, ok, fn) {
  const d = modal(`<form><h3>${title}</h3>${fields.map(f => `<label>${f.label}<input name="${f.name}" value="${esc(f.value)}" ${f.attrs}></label>`).join("")}<p class="err"></p><div class="row"><button type="button" class="ghost" data-act="close">रद्द करा</button><button class="primary">${ok}</button></div></form>`);
  $("form", d).onsubmit = async e => { e.preventDefault(); try { await fn(Object.fromEntries(new FormData(e.target))); d.close(); } catch (x) { $(".err", d).textContent = x.message; } };
}
const F = {
  name: v => ({ name: "name", label: "नाव", value: v, attrs: "required minlength=2 maxlength=80" }),
  user: v => ({ name: "username", label: "वापरकर्ता नाव (लॉगिनसाठी)", value: v, attrs: 'required pattern="[a-zA-Z0-9_.]{3,30}" autocapitalize="none"' }),
};

/* ---------- login / registration ---------- */
function authView(mode = "login", role = "customer") {
  clearInterval(timer);
  const reg = mode === "register";
  $("#app").className = "authwrap";
  $("#app").innerHTML = `<div class="pole"></div><section class="hero2"><div class="wrap"><div class="pole3d" aria-hidden="true"></div><h1 class="bigbrand">${APP}</h1><p class="lead">रांगेत उभे राहू नका, तुमची वेळ आरक्षित करा.</p></div></section>
  <div class="sheet"><div class="tabs"><button class="${reg ? "" : "on"}" data-act="auth" data-mode="login">लॉगिन</button><button class="${reg ? "on" : ""}" data-act="auth" data-mode="register">नोंदणी</button></div>
  <form id="af">
   ${reg ? `<div class="seg"><button type="button" class="${role === "customer" ? "on" : ""}" data-act="auth" data-mode="register" data-role="customer">ग्राहक</button><button type="button" class="${role === "barber" ? "on" : ""}" data-act="auth" data-mode="register" data-role="barber">न्हावी</button></div><p class="hint">तुम्हाला मिळालेला नोंदणी कोड येथे टाका.</p>` : ""}
   <label>वापरकर्ता नाव<input name="username" autocomplete="username" autocapitalize="none" required></label>
   ${reg ? `<label>नोंदणी कोड<input name="code" autocapitalize="characters" maxlength="12" required></label>` : ""}
   ${reg && role === "customer" ? `<label>मोबाईल नंबर (१० अंकी)<input name="mobile" inputmode="numeric" maxlength="10" pattern="[6-9][0-9]{9}" required></label><p class="hint" style="margin-top:-6px">एका मोबाईल नंबरवर एकच ग्राहक खाते असू शकते.</p>` : ""}
   <label>पासवर्ड<input name="password" type="password" minlength="6" autocomplete="${reg ? "new-password" : "current-password"}" required></label>
   <p class="err" id="ae"></p><button class="primary wide">${reg ? "नोंदणी करा" : "लॉगिन करा"}</button></form></div>`;
  $("#af").onsubmit = async e => {
    e.preventDefault();
    try { me = await api(reg ? "/register/" + role : "/login", "POST", Object.fromEntries(new FormData(e.target))); home(); }
    catch (x) { $("#ae").textContent = x.message; }
  };
}
function home() { me.role === "admin" ? adminView() : me.role === "barber" ? barberView() : customerView(); }

/* ---------- people lists (admin: barbers, barber: customers) ---------- */
async function loadPeople(base) {
  people = await api(base);
  const pending = people.filter(p => !p.registered).length;
  if (base === "/admin/barbers") stats([[people.length, "एकूण न्हावी"], [people.filter(p => p.registered && p.is_active && p.is_available).length, "आता उपलब्ध"], [pending, "नोंदणी बाकी"]]);
  else stats([[people.length, "एकूण ग्राहक"], [pending, "नोंदणी बाकी"]]);
  const el = $("#people"); if (!el) return;
  put(el, people.map(p => pcard(p, base)).join("") || `<p class="empty">अजून कोणीही नाही. वर "नवीन" बटण दाबून सुरुवात करा.</p>`);
}
function pcard(p, base) {
  const isB = base === "/admin/barbers";
  const st = !p.registered ? `<span class="chip warn">नोंदणी बाकी</span>` : p.is_active ? `<span class="chip ok">सक्रिय</span>` : `<span class="chip off">निष्क्रिय</span>`;
  const av = isB && p.registered && p.is_active ? `<span class="chip ${p.is_available ? "ok live" : "off"}">${p.is_available ? "उपलब्ध" : "अनुपलब्ध"}</span>` : "";
  const dot = isB && p.registered && p.is_active ? `<i class="dot ${p.is_available ? "on" : ""}"></i>` : "";
  const d = `data-base="${base}" data-id="${p.id}"`;
  return `<article class="card"><div class="top"><div class="id"><span class="av">${ini(p.name)}${dot}</span><div><h3>${esc(p.name)}</h3><p class="sub">@${esc(p.username)}</p>${p.mobile ? `<p class="sub">मोबाईल: ${esc(p.mobile)}</p>` : ""}</div></div><div class="chips">${st}${av}</div></div>
  ${p.code ? `<p class="code">नोंदणी कोड: <b>${esc(p.code)}</b> <button class="link" data-act="copy" data-v="${esc(p.code)}">कॉपी करा</button></p>` : ""}
  <div class="acts"><button class="ghost mini" data-act="pEdit" ${d}>बदल करा</button>
  <button class="ghost mini" data-act="pToggle" ${d} data-on="${p.is_active ? 0 : 1}">${p.is_active ? "निष्क्रिय करा" : "सक्रिय करा"}</button>
  <button class="ghost mini" data-act="pCode" ${d} data-reg="${p.registered ? 1 : 0}">${p.registered ? "पासवर्ड रीसेट" : "नवीन कोड"}</button>
  <button class="ghost mini danger" data-act="pDel" ${d}>हटवा</button></div></article>`;
}

/* ---------- admin ---------- */
function adminView() {
  layout(`<h2 class="hi">प्रशासक पॅनेल</h2><p class="lead">न्हावी जोडा, बदला आणि व्यवस्थापित करा.</p><div id="stats" class="stats"></div>`,
    `<div class="sechead"><h2 class="sec">न्हावी</h2><button class="primary" data-act="pAdd" data-base="/admin/barbers">${ico.plus} नवीन न्हावी</button></div><div id="people">${SKEL}</div>`);
  poll(() => loadPeople("/admin/barbers"));
}

/* ---------- barber ---------- */
function barberView(tab = "today") {
  const nav = `<nav class="nav"><button class="${tab === "today" ? "on" : ""}" data-act="btab" data-tab="today">${ico.today}<span>आजचे ग्राहक</span></button><button class="${tab === "cust" ? "on" : ""}" data-act="btab" data-tab="cust">${ico.users}<span>माझे ग्राहक</span></button></nav>`;
  layout(`<h2 class="hi">नमस्कार,<br>${esc(me.name)}</h2><section id="av"></section><div id="stats" class="stats two"></div>`,
    tab === "today" ? `<div id="today">${SKEL}</div>` : `<div class="sechead"><h2 class="sec">माझे ग्राहक</h2><button class="primary" data-act="pAdd" data-base="/barber/customers">${ico.plus} नवीन ग्राहक</button></div><div id="people">${SKEL}</div>`, nav);
  paintAvail();
  poll(tab === "today" ? loadToday : () => loadPeople("/barber/customers"));
}
function paintAvail() {
  const on = me.is_available, el = $("#av"); if (!el) return;
  el.className = "avail" + (on ? " on" : "");
  el.innerHTML = `<div><b>${on ? "तुम्ही उपलब्ध आहात" : "तुम्ही अनुपलब्ध आहात"}</b><p class="sub">${on ? "ग्राहक तुमच्याकडे बुकिंग करू शकतात" : "ग्राहकांना बुकिंग करता येणार नाही"}</p></div><button class="sw" role="switch" aria-checked="${on}" aria-label="उपलब्धता" data-act="avail"></button>`;
}
async function loadToday() {
  const d = await api("/barber/appointments");
  stats([[d.queue.length, "रांगेत"], [d.slots.length, "आरक्षित वेळा"]]);
  const row = a => `<article class="card"><div class="top"><div class="id"><span class="av">${ini(a.customer)}</span><div><h3>${esc(a.customer)}</h3><p class="sub">${esc(a.mobile || "")}</p></div></div><span class="chip">${a.kind === "queue" ? "रांगेत क्र. " + a.pos : fmtD(a.date) + ", " + fmtT(a.time)}</span></div><div class="row"><button class="go" data-act="done" data-id="${a.id}">${ico.check} पूर्ण झाले</button><button class="ghost danger" data-act="cancel" data-id="${a.id}">रद्द करा</button></div></article>`;
  const el = $("#today"); if (!el) return;
  put(el, `<h2 class="sec">रांग <span class="count">${d.queue.length}</span></h2>${d.queue.map(row).join("") || '<p class="empty">रांगेत कोणीही नाही.</p>'}<h2 class="sec">आरक्षित वेळा <span class="count">${d.slots.length}</span></h2>${d.slots.map(row).join("") || '<p class="empty">आरक्षित वेळा नाहीत.</p>'}`);
}

/* ---------- customer ---------- */
function customerView() {
  layout(`<h2 class="hi">नमस्कार,<br>${esc(me.name)}</h2><p class="lead">तुमच्या आवडत्या न्हाव्याकडे रांगेत सामील व्हा किंवा वेळ आरक्षित करा.</p><div id="mine"></div><div id="stats" class="stats two"></div>`,
    `<h2 class="sec">न्हावी निवडा</h2><div id="barbers">${SKEL}</div>`);
  poll(async () => {
    const [m, b] = await Promise.all([api("/my/appointments"), api("/barbers")]);
    if (!$("#mine")) return;
    stats([[b.filter(x => x.is_available).length, "उपलब्ध न्हावी"], [b.reduce((s, x) => s + x.queue, 0), "रांगेत एकूण"]]);
    put($("#mine"), m.map(a => `<article class="card mine"><div class="qring">${a.kind === "queue" ? `<b>${a.pos}</b>` : ico.today}</div><div><p class="k">${esc(a.barber)} यांच्याकडे तुमची भेट</p><p class="big">${a.kind === "queue" ? (a.pos === 1 ? "तुम्ही पुढचे आहात" : "रांगेत तुमचा क्रमांक") : fmtT(a.time) + "<br><span class='k'>" + fmtD(a.date) + "</span>"}</p><button class="light mini" data-act="cancel" data-id="${a.id}">भेट रद्द करा</button></div></article>`).join(""));
    const has = m.length > 0;
    put($("#barbers"), (has ? `<p class="hint">नवीन बुकिंगसाठी आधी सध्याची भेट रद्द करा.</p>` : "") + (b.map(x => `<article class="card"><div class="top"><div class="id"><span class="av">${ini(x.name)}<i class="dot ${x.is_available ? "on" : ""}"></i></span><div><h3>${esc(x.name)}</h3><p class="sub">रांगेत ${x.queue} जण</p></div></div><span class="chip ${x.is_available ? "ok live" : "off"}">${x.is_available ? "उपलब्ध" : "अनुपलब्ध"}</span></div>
      <div class="row"><button class="gold" data-act="queue" data-id="${x.id}" ${x.is_available && !has ? "" : "disabled"}>रांगेत सामील व्हा</button><button class="ghost" data-act="slots" data-id="${x.id}" data-name="${esc(x.name)}" ${x.is_available && !has ? "" : "disabled"}>वेळ निवडा</button></div></article>`).join("") || `<p class="empty">सध्या कोणतेही न्हावी नाहीत.</p>`));
  });
}
async function paintSlots(date) {
  let dlg = $("#sd"); if (!dlg) { dlg = modal(""); dlg.id = "sd"; }
  const r = await api(`/slots?barber_id=${slotCtx.id}${date ? "&date=" + date : ""}`);
  slotCtx.date = r.date;
  dlg.innerHTML = `<h3>${esc(slotCtx.name)} — वेळ निवडा</h3><div class="dates" style="margin-top:12px">${r.dates.map((x, i) => `<button class="${x === r.date ? "on" : ""}" data-act="slotDate" data-date="${x}">${i === 0 ? "आज" : i === 1 ? "उद्या" : fmtD(x)}</button>`).join("")}</div>
  <div class="slots">${r.slots.map((s, i) => { const [p, t] = tparts(s.time); return `<button style="--i:${i}" ${s.free ? "" : "disabled"} data-act="slotPick" data-time="${s.time}"><small>${p}</small><b>${t}</b></button>`; }).join("")}</div><div class="row"><button class="ghost" data-act="close">बंद करा</button></div>`;
}

/* ---------- actions ---------- */
const acts = {
  auth: d => authView(d.mode, d.role || "customer"),
  logout: () => run(async () => { await api("/logout", "POST"); me = null; authView(); }),
  close: () => $("dialog[open]")?.close(),
  copy: d => navigator.clipboard?.writeText(d.v).then(() => toast("कोड कॉपी झाला")),
  pAdd: d => ask(`नवीन ${NOUN[d.base]}`, [F.name(""), F.user("")], "जोडा", async v => { await api(d.base, "POST", v); refresh(); }),
  pEdit: d => { const p = people.find(x => x.id == d.id); ask("बदल करा", [F.name(p.name), F.user(p.username)], "जतन करा", async v => { await api(`${d.base}/${d.id}`, "PATCH", v); refresh(); }); },
  pToggle: d => run(async () => { await api(`${d.base}/${d.id}`, "PATCH", { is_active: d.on === "1" }); refresh(); }),
  pCode: d => { if (d.reg === "1" && !confirm("पासवर्ड रीसेट करायचा? जुना पासवर्ड बंद होईल आणि नवीन नोंदणी कोड मिळेल.")) return; run(async () => { await api(`${d.base}/${d.id}/code`, "POST"); refresh(); }); },
  pDel: (d, b) => { if (confirm("हे कायमचे हटवायचे का? त्यांच्या सर्व भेटीही हटतील.")) run(async () => { await api(`${d.base}/${d.id}`, "DELETE"); await leave(b); refresh(); }); },
  btab: d => barberView(d.tab),
  avail: () => run(async () => { const r = await api("/barber/availability", "PATCH", { is_available: !me.is_available }); me.is_available = r.is_available; paintAvail(); }),
  done: (d, b) => run(async () => { await api(`/appointments/${d.id}/complete`, "POST"); await leave(b); toast("पूर्ण म्हणून नोंदवले"); refresh(); }),
  cancel: (d, b) => { if (confirm("ही भेट रद्द करायची का?")) run(async () => { await api(`/appointments/${d.id}/cancel`, "POST"); await leave(b); refresh(); }); },
  queue: d => run(async () => { await api("/appointments", "POST", { barber_id: +d.id, kind: "queue" }); toast("तुम्ही रांगेत सामील झालात"); refresh(); }),
  slots: d => { slotCtx = { id: +d.id, name: d.name }; run(() => paintSlots()); },
  slotDate: d => run(() => paintSlots(d.date)),
  slotPick: async d => {
    try { await api("/appointments", "POST", { barber_id: slotCtx.id, kind: "slot", date: slotCtx.date, time: d.time }); $("#sd")?.close(); toast("वेळ आरक्षित झाली"); refresh(); }
    catch (e) { toast(e.message, true); run(() => paintSlots(slotCtx.date)); }
  },
};
document.addEventListener("click", e => { const b = e.target.closest("[data-act]"); if (b && acts[b.dataset.act]) acts[b.dataset.act](b.dataset, b); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
(async () => { try { me = await api("/me"); home(); } catch { authView(); } })();
