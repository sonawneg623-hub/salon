"use strict";
/* Motion: screens are updated in place, so animation only happens where something really changed. */
const reduced = matchMedia("(prefers-reduced-motion:reduce)").matches;
const EASE = "cubic-bezier(.22,1,.36,1)";
const KEEP = ["enter", "bump", "busy"];  // classes added while running; a redraw must not strip them

const roll = el => { if (!reduced) el.animate([{ transform: "translateY(.6em)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 420, easing: EASE }); };
function flash(el, cls, ms) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); setTimeout(() => el.classList.remove(cls), ms); }
function drop(el, animate) {
  if (!animate || reduced || el.nodeType !== 1 || !el.dataset.k || el.classList.contains("out")) return el.remove();
  el.classList.add("leaving"); setTimeout(() => el.remove(), 300);
}

function morph(a, b) {  // make node `a` look like node `b` without replacing it
  if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  const keep = KEEP.filter(c => a.classList.contains(c)), before = a.hasAttribute("data-tick") ? a.textContent : null;
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  if (keep.length) a.classList.add(...keep);
  children(a, b, false);
  if (before !== null && before !== a.textContent) roll(a);
}

// items with data-k keep their identity: they slide when they move, fade when added or removed
function children(old, src, top) {
  const wanted = new Set([...src.children].map(c => c.dataset.k).filter(Boolean)), have = new Map();
  const from = new Map();
  for (const c of [...old.children]) {
    if (!c.dataset.k || c.classList.contains("leaving")) continue;
    if (top) from.set(c, c.getBoundingClientRect().top);
    if (wanted.has(c.dataset.k)) have.set(c.dataset.k, c); else drop(c, top);
  }
  let at = old.firstChild;
  const skip = () => { while (at?.classList?.contains("leaving")) at = at.nextSibling; };
  for (const n of [...src.childNodes]) {
    skip();
    const k = n.nodeType === 1 ? n.dataset.k : undefined;
    const m = k ? have.get(k) : at && at.nodeName === n.nodeName && !at.dataset?.k ? at : null;
    if (m) {
      if (m === at) at = at.nextSibling; else old.insertBefore(m, at);
      const changed = k && m.dataset.v !== n.dataset.v;
      morph(m, n);
      if (changed && top) flash(m, "bump", 900);
    } else {
      old.insertBefore(n, at);
      if (top && k) flash(n, "enter", 600);
    }
  }
  skip();
  while (at) { const next = at.nextSibling; if (!at.classList?.contains("leaving")) drop(at, false); at = next; skip(); }
  if (reduced) return;
  for (const [el, y] of from) {
    const dy = el.isConnected && !el.classList.contains("leaving") ? y - el.getBoundingClientRect().top : 0;
    if (Math.abs(dy) > 2) el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 420, easing: EASE });
  }
}
function patch(el, html, top = false) {
  if (!el) return;
  const t = document.createElement("template"); t.innerHTML = html;
  children(el, t.content, top);
}

// a thin bar at the top, and a spinner on the tapped button, while a change is being saved
let tapped = null, saving = 0;
document.addEventListener("click", e => { const b = e.target.closest("button"); if (b) { tapped = b; setTimeout(() => { tapped = null; }, 0); } }, true);
function working(change) {  // only requests started by this tap count; background refreshes stay silent
  const b = tapped; tapped = null;
  if (!b && !change) return () => {};
  b?.classList.add("busy"); if (change) { saving++; document.documentElement.classList.add("saving"); }
  return () => { b?.classList.remove("busy"); if (change && !--saving) document.documentElement.classList.remove("saving"); };
}

// page change: the content slides towards the tab you chose and the tab marker travels with it
function transition(dir, swap) {
  const app = document.getElementById("app");
  if (!document.startViewTransition || reduced) return swap();
  document.documentElement.dataset.dir = dir;
  app.dataset.vt = "1";  // the transition replaces the old entrance animations
  const t = document.startViewTransition(swap);
  t.ready.catch(() => {});
  t.finished.finally(() => delete document.documentElement.dataset.dir);
}

// public homepage: the three steps and the services arrive one after another as they scroll into view
function reveal(sel) {
  if (reduced || !("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("seen"); io.unobserve(e.target); } }), { threshold: .2 });
  document.querySelectorAll(sel).forEach(el => { el.style.setProperty("--i", [...el.parentElement.children].indexOf(el)); el.classList.add("reveal"); io.observe(el); });
}
