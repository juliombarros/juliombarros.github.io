/* lib.js: shared chart helpers (tokens, tooltip, table view, sizing, data loading, boot).
   Every chart registers a renderer with JB.register(name, fn); JB.boot() finds
   elements carrying data-viz="name" and renders them when they near the viewport. */
(function () {
  "use strict";
  const root = document.documentElement.getAttribute("data-root") || "";
  const css = getComputedStyle(document.documentElement);
  const token = (n) => css.getPropertyValue(n).trim();

  const C = {
    blue: token("--blue"), orange: token("--orange"), ink: token("--ink"), ink2: token("--ink-2"),
    ink3: token("--ink-3"), ink4: token("--ink-4"), rule: token("--rule"), axis: token("--axis"),
    ref: token("--ref"), bg: token("--bg"), bgSoft: token("--bg-soft"),
    night: token("--night"), ember: token("--ember"),
  };

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- numbers: true minus sign, fixed decimals */
  const MINUS = "−";
  function num(v, d = 2, signed = false) {
    if (v == null || !isFinite(v)) return "n/a";
    const s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
    if (v < 0 && Number(s.replace(/,/g, "")) !== 0) return MINUS + s;
    return (signed && v > 0 ? "+" : "") + s;
  }
  const int = (v) => Math.round(v).toLocaleString("en-US");

  /* ---------- data */
  const cache = new Map();
  function json(path) {
    if (!cache.has(path)) cache.set(path, fetch(root + path).then((r) => {
      if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.json(); }));
    return cache.get(path);
  }
  function bin(path) {
    if (!cache.has(path)) cache.set(path, fetch(root + path).then((r) => {
      if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.arrayBuffer(); }));
    return cache.get(path);
  }

  /* ---------- tooltip: one element, filled with textContent only */
  let tipEl = null;
  function tipNode() {
    if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "tip"; tipEl.setAttribute("role", "tooltip");
                  document.body.appendChild(tipEl); }
    return tipEl;
  }
  /* spec = { head, rows: [{ label, value, color, dashed }] } ; at = {x, y} viewport px */
  function showTip(spec, at) {
    const el = tipNode();
    el.replaceChildren();
    if (spec.head) { const h = document.createElement("div"); h.className = "t-head"; h.textContent = spec.head; el.appendChild(h); }
    for (const r of spec.rows || []) {
      const row = document.createElement("div"); row.className = "t-row";
      const k = document.createElement("span"); k.className = "k";
      if (r.color) { const key = document.createElement("span"); key.className = "t-key" + (r.dashed ? " dashed" : "");
                     key.style.borderColor = r.color; k.appendChild(key); }
      k.appendChild(document.createTextNode(r.label));
      const v = document.createElement("span"); v.className = "v"; v.textContent = r.value;
      row.append(k, v); el.appendChild(row);
    }
    el.classList.add("on");
    const pad = 14, w = el.offsetWidth, h = el.offsetHeight;
    let x = at.x + pad, y = at.y - h - pad;
    if (x + w > window.innerWidth - 8) x = at.x - w - pad;
    if (y < 8) y = at.y + pad;
    el.style.left = `${Math.max(8, x)}px`; el.style.top = `${y}px`;
  }
  function hideTip() { if (tipEl) tipEl.classList.remove("on"); }
  window.addEventListener("scroll", hideTip, { passive: true });

  /* ---------- table view: a button that toggles a plain table (the accessible twin of a chart) */
  function tableView(host, getTable, label = "Show the data") {
    const tools = document.createElement("div"); tools.className = "fig-tools";
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "text-btn";
    btn.textContent = label; btn.setAttribute("aria-expanded", "false");
    tools.appendChild(btn); host.appendChild(tools);
    let box = null;
    btn.addEventListener("click", () => {
      const open = btn.getAttribute("aria-expanded") === "true";
      if (open) { box.remove(); box = null; btn.textContent = label; btn.setAttribute("aria-expanded", "false"); return; }
      const { columns, rows, caption } = getTable();
      box = document.createElement("div"); box.className = "data-table";
      const t = document.createElement("table");
      if (caption) { const c = document.createElement("caption"); c.className = "sr-only"; c.textContent = caption; t.appendChild(c); }
      const thead = t.createTHead().insertRow();
      for (const c of columns) { const th = document.createElement("th"); th.scope = "col"; th.textContent = c; thead.appendChild(th); }
      const tb = t.createTBody();
      for (const r of rows) { const tr = tb.insertRow(); for (const v of r) tr.insertCell().textContent = v; }
      box.appendChild(t); tools.after(box);
      btn.textContent = "Hide the data"; btn.setAttribute("aria-expanded", "true");
    });
    return { refresh() { if (box) { btn.click(); btn.click(); } } };
  }

  /* ---------- sizing: call fn(width) now and on width changes */
  function onWidth(el, fn) {
    let last = -1, raf = 0;
    const run = () => { raf = 0; const w = Math.round(el.clientWidth); if (w > 0 && w !== last) { last = w; fn(w); } };
    new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(run); }).observe(el);
    run();
  }

  /* ---------- planar map fit (all geometry is pre-projected to km, y north) */
  function bboxOf(features) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const walk = (c) => { if (typeof c[0] === "number") { if (c[0] < x0) x0 = c[0]; if (c[0] > x1) x1 = c[0];
                                                         if (c[1] < y0) y0 = c[1]; if (c[1] > y1) y1 = c[1]; }
                          else c.forEach(walk); };
    for (const f of features) walk(f.geometry.coordinates);
    return [x0, y0, x1, y1];
  }
  /* returns projection p([x,y]) -> [px,py], with .k (px per km); fits bbox into w x h with padding */
  function fit(b, w, h, pad = 12, align = 0.5) {
    const k = Math.min((w - 2 * pad) / (b[2] - b[0]), (h - 2 * pad) / (b[3] - b[1]));
    const ox = pad + ((w - 2 * pad) - k * (b[2] - b[0])) * align, oy = pad + ((h - 2 * pad) - k * (b[3] - b[1])) / 2;
    const p = (c) => [ox + (c[0] - b[0]) * k, oy + (b[3] - c[1]) * k];
    p.k = k; p.ox = ox; p.oy = oy; p.bx = b[0]; p.by = b[3];
    p.invert = (q) => [b[0] + (q[0] - ox) / k, b[3] - (q[1] - oy) / k];
    return p;
  }
  /* path string for SVG, or draw into a canvas context, from planar GeoJSON geometry */
  function pathD(geom, p) {
    const ring = (r) => r.map((c, i) => { const q = p(c); return (i ? "L" : "M") + q[0].toFixed(1) + "," + q[1].toFixed(1); }).join("") + "Z";
    const line = (r) => r.map((c, i) => { const q = p(c); return (i ? "L" : "M") + q[0].toFixed(1) + "," + q[1].toFixed(1); }).join("");
    switch (geom.type) {
      case "Polygon": return geom.coordinates.map(ring).join("");
      case "MultiPolygon": return geom.coordinates.map((pg) => pg.map(ring).join("")).join("");
      case "LineString": return line(geom.coordinates);
      case "MultiLineString": return geom.coordinates.map(line).join("");
    }
    return "";
  }
  function pathCtx(ctx, geom, p) {
    const ring = (r, close) => { r.forEach((c, i) => { const q = p(c); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); if (close) ctx.closePath(); };
    switch (geom.type) {
      case "Polygon": geom.coordinates.forEach((r) => ring(r, true)); break;
      case "MultiPolygon": geom.coordinates.forEach((pg) => pg.forEach((r) => ring(r, true))); break;
      case "LineString": ring(geom.coordinates, false); break;
      case "MultiLineString": geom.coordinates.forEach((r) => ring(r, false)); break;
    }
  }

  /* canvas sized for the device pixel ratio */
  function hidpi(canvas, w, h) {
    const r = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * r); canvas.height = Math.round(h * r);
    canvas.style.width = w + "px"; canvas.style.height = h + "px";
    const ctx = canvas.getContext("2d"); ctx.setTransform(r, 0, 0, r, 0, 0);
    return ctx;
  }

  /* ---------- scales and ticks (no dependency) */
  function linear(domain, range) {
    const [d0, d1] = domain, [r0, r1] = range;
    const f = (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
    f.invert = (q) => d0 + ((q - r0) / (r1 - r0)) * (d1 - d0);
    f.domain = domain; f.range = range;
    return f;
  }
  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  }
  function niceDomain(lo, hi, count = 5) {
    const s = niceStep((hi - lo) / count);
    return [Math.floor(lo / s) * s, Math.ceil(hi / s) * s];
  }
  function ticks(lo, hi, count = 5) {
    const s = niceStep((hi - lo) / count), out = [];
    for (let v = Math.ceil(lo / s - 1e-9) * s; v <= hi + s * 1e-9; v += s) out.push(Math.round(v / s) * s);
    return out.map((v) => +v.toPrecision(12));
  }

  /* ---------- monotone cubic curve (Fritsch-Carlson), as Bezier segments through screen points */
  function monoSegs(pts) {
    const n = pts.length, segs = [];
    if (n < 2) return segs;
    const m = [], t = new Array(n);
    for (let i = 0; i < n - 1; i++) m[i] = (pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]);
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
      if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
    }
    for (let i = 0; i < n - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], h = (x1 - x0) / 3;
      segs.push([[x0, y0], [x0 + h, y0 + t[i] * h], [x1 - h, y1 - t[i + 1] * h], [x1, y1]]);
    }
    return segs;
  }
  const f1 = (p) => p[0].toFixed(1) + "," + p[1].toFixed(1);
  function monoPath(pts) {
    const s = monoSegs(pts);
    if (!s.length) return "";
    return "M" + f1(s[0][0]) + s.map((g) => "C" + f1(g[1]) + " " + f1(g[2]) + " " + f1(g[3])).join("");
  }
  /* closed band between an upper and a lower monotone curve sharing x positions */
  function monoBand(top, bottom) {
    const a = monoSegs(top), b = monoSegs(bottom);
    if (!a.length) return "";
    let d = "M" + f1(a[0][0]) + a.map((g) => "C" + f1(g[1]) + " " + f1(g[2]) + " " + f1(g[3])).join("");
    d += "L" + f1(b[b.length - 1][3]);
    for (let i = b.length - 1; i >= 0; i--) d += "C" + f1(b[i][2]) + " " + f1(b[i][1]) + " " + f1(b[i][0]);
    return d + "Z";
  }

  /* ---------- svg helper */
  const NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs = {}, parent) {
    const el = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] != null) el.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(el);
    return el;
  }

  /* ---------- registry + lazy boot */
  const renderers = {};
  function register(name, fn) { renderers[name] = fn; }
  function boot() {
    const els = [...document.querySelectorAll("[data-viz]")];
    const start = (el) => {
      if (el.__booted) return; el.__booted = true;
      const fn = renderers[el.getAttribute("data-viz")];
      if (!fn) { console.warn("no renderer for", el.getAttribute("data-viz")); return; }
      Promise.resolve(fn(el)).catch((e) => {
        console.error(e);
        const m = document.createElement("p"); m.className = "fig-notes";
        m.textContent = "This figure could not be loaded. Please reload the page."; el.appendChild(m);
      });
    };
    if (!("IntersectionObserver" in window)) { els.forEach(start); return; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); start(e.target); }
    }, { rootMargin: "400px 0px" });
    els.forEach((el) => io.observe(el));
  }

  /* ---------- e-mail assembled at runtime (kept out of the static HTML) */
  function mail() {
    document.querySelectorAll("[data-mail]").forEach((a) => {
      const [u, d] = a.getAttribute("data-mail").split("|");
      a.href = "mailto:" + u + "@" + d;
      const label = a.querySelector("[data-mail-text]");
      if (label) label.textContent = u + "@" + d;
    });
  }

  window.JB = { root, C, token, reducedMotion, num, int, MINUS, json, bin, showTip, hideTip, tableView, onWidth,
                bboxOf, fit, pathD, pathCtx, hidpi, svg, register, boot, mail, linear, niceDomain, ticks, monoPath, monoBand };
  document.addEventListener("DOMContentLoaded", () => { mail(); boot(); });
})();
