/* notill.js: figures for "No-Till Expansion and Dry-Season Burned Area in Brazil".
   Data: data/notill/notill.json (monthly coefficients scaled to a 0.10 rise in the no-till share,
   municipality centroids with the 2006-2017 change in the no-till share), data/geo/brazil.json. */
(function () {
  "use strict";
  const { C, svg, num } = JB;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const OUT = {
    mcd64a1: { label: "Burned area · MODIS", short: "MODIS", unit: "pp", long: "Monthly burned area, MODIS MCD64A1, percentage points of municipal area", d: 3 },
    gfed5_total: { label: "Burned area · GFED5", short: "GFED5", unit: "pp", long: "Monthly burned area, GFED5, percentage points of municipal area", d: 3 },
    PM25: { label: "PM2.5 · MERRA-2", short: "PM2.5", unit: "µg/m³", long: "Monthly surface PM2.5, MERRA-2, µg/m³", d: 2 },
  };
  // change in the no-till share, percentage points: one negative class, a neutral band, five positive steps
  const CLASSES = [
    { lo: -Infinity, hi: -2, color: "#e0605a", label: "Below −2" },
    { lo: -2, hi: 2, color: "#dcdcdc", label: "−2 to 2" },
    { lo: 2, hi: 5, color: "#9dc8f7", label: "2 to 5" },
    { lo: 5, hi: 10, color: "#6aabf1", label: "5 to 10" },
    { lo: 10, hi: 20, color: "#338ced", label: "10 to 20" },
    { lo: 20, hi: 40, color: "#1b64be", label: "20 to 40" },
    { lo: 40, hi: Infinity, color: "#0e3d7e", label: "40 or more" },
  ];
  const classOf = (v) => CLASSES.findIndex((c) => v >= c.lo && v < c.hi);
  const DRAW_ORDER = [1, 0, 2, 3, 4, 5, 6];

  let dataP = null;
  const load = () => dataP || (dataP = Promise.all([JB.json("data/notill/notill.json"), JB.json("data/geo/brazil.json")])
    .then(([d, geo]) => ({ d, geo })));
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /* ================================================================ dot map */
  JB.register("notill-map", async (host) => {
    const { d, geo } = await load();
    const M = d.muni, n = M.x.length;
    const cls = new Int8Array(n); for (let i = 0; i < n; i++) cls[i] = classOf(M.ds[i]);
    const counts = CLASSES.map((_, k) => cls.reduce((a, c) => a + (c === k), 0));
    const sorted = [...M.farm_kha].sort((a, b) => a - b), p98 = sorted[Math.floor(0.98 * (n - 1))];
    const rad = (v) => 0.8 + 2.5 * Math.sqrt(Math.min(v, p98) / p98);

    host.replaceChildren();
    const legend = el("div");
    legend.style.cssText = "font-family:var(--sans);font-size:0.78rem;color:var(--ink-3);margin:0 0 0.9rem";
    const lt = el("div", null, "Change in the share of farm area under no-till, 2006 to 2017, percentage points");
    lt.style.marginBottom = "0.4rem";
    const row = el("div"); row.style.cssText = "display:flex;flex-wrap:wrap;gap:2px";
    CLASSES.forEach((c, k) => {
      const cell = el("div"); cell.style.cssText = "flex:1 1 4.5rem;min-width:4.5rem";
      const sw = el("div"); sw.style.cssText = `height:8px;background:${c.color};border-radius:${k === 0 ? "4px 0 0 4px" : k === CLASSES.length - 1 ? "0 4px 4px 0" : "0"}`;
      const lb = el("div", null, c.label); lb.style.cssText = "margin-top:0.3rem;color:var(--ink-2);font-variant-numeric:tabular-nums";
      cell.append(sw, lb); row.appendChild(cell);
    });
    const size = el("div", null, "Dot area scales with the municipality’s farm area in 2017.");
    size.style.marginTop = "0.45rem";
    legend.append(lt, row, size);
    const box = el("div", "chart");
    box.style.position = "relative";
    host.append(legend, box);
    const bb = JB.bboxOf(geo.states.features);

    let grid = null, P = null, cell = 14;
    function draw(w) {
      const h = Math.round(Math.min(w * 0.98, 660));
      box.replaceChildren();
      box.style.height = h + "px";
      const s = svg("svg", { width: w, height: h, "aria-hidden": "true" }, box);
      s.style.position = "absolute";
      P = JB.fit(bb, w, h, 6);
      for (const f of geo.states.features) svg("path", { d: JB.pathD(f.geometry, P), fill: "#f4f4f2", stroke: "#ffffff", "stroke-width": 1 }, s);
      const cv = document.createElement("canvas");
      cv.setAttribute("role", "img");
      cv.setAttribute("aria-label", "Dot map of Brazil's 5,533 municipalities coloured by the 2006 to 2017 change in the no-till share; the largest increases are in the Cerrado soybean frontier and the South");
      cv.style.cssText = "position:absolute;inset:0";
      box.appendChild(cv);
      const g = JB.hidpi(cv, w, h);
      const px = new Float32Array(n), py = new Float32Array(n);
      for (let i = 0; i < n; i++) { const q = P([M.x[i], M.y[i]]); px[i] = q[0]; py[i] = q[1]; }
      const scale = Math.max(0.7, Math.min(1.1, w / 820));
      for (const k of DRAW_ORDER) {
        g.fillStyle = CLASSES[k].color;
        for (let i = 0; i < n; i++) if (cls[i] === k) {
          g.beginPath(); g.arc(px[i], py[i], rad(M.farm_kha[i]) * scale, 0, 2 * Math.PI); g.fill();
        }
      }
      // spatial hash for nearest-point hover
      grid = new Map();
      for (let i = 0; i < n; i++) {
        const key = Math.floor(px[i] / cell) + "," + Math.floor(py[i] / cell);
        (grid.get(key) || grid.set(key, []).get(key)).push(i);
      }
      const ring = svg("circle", { r: 6, fill: "none", stroke: C.ink, "stroke-width": 1.5, opacity: 0 }, svg("svg", { width: w, height: h, style: "position:absolute;inset:0;pointer-events:none" }, box));
      cv.addEventListener("pointermove", (e) => {
        const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        const cx = Math.floor(mx / cell), cy = Math.floor(my / cell);
        let best = -1, bd = 12 * 12;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of grid.get(cx + a + "," + (cy + b)) || []) {
          const dd = (px[i] - mx) ** 2 + (py[i] - my) ** 2; if (dd < bd) { bd = dd; best = i; }
        }
        if (best < 0) { ring.setAttribute("opacity", 0); JB.hideTip(); return; }
        ring.setAttribute("cx", px[best]); ring.setAttribute("cy", py[best]); ring.setAttribute("opacity", 1);
        JB.showTip({ head: "Municipality", rows: [
          { label: "Change in no-till share", value: `${num(M.ds[best], 1, true)} pp`, color: CLASSES[cls[best]].color },
          { label: "Farm area, 2017", value: `${JB.int(M.farm_kha[best] * 1000)} ha` }] }, { x: e.clientX, y: e.clientY });
      });
      cv.addEventListener("pointerleave", () => { ring.setAttribute("opacity", 0); JB.hideTip(); });
    }
    JB.onWidth(box, draw);
    JB.tableView(host.parentElement, () => ({
      caption: "Municipalities by change in the no-till share",
      columns: ["Change in no-till share (pp)", "Municipalities", "Share of municipalities"],
      rows: CLASSES.map((c, k) => [c.label, JB.int(counts[k]), num((100 * counts[k]) / n, 1) + "%"]),
    }), "Show the distribution");
  });

  /* ================================================================ monthly coefficients */
  function monthly(box, S, w, opt = {}) {
    const h = opt.h || 300, m = opt.m || { t: 26, r: 10, b: 30, l: 46 };
    const o = OUT[S.outcome];
    const s = svg("svg", { width: w, height: h, role: "img",
      "aria-label": `${o.long}: change by calendar month for a 10-point rise in the no-till share, relative to December` }, box);
    const x = JB.linear([0.4, 12.6], [m.l, w - m.r]);
    const lo = Math.min(0, ...S.lo), hi = Math.max(0, ...S.hi), dom = JB.niceDomain(lo, hi, 5), y = JB.linear(dom, [h - m.b, m.t]);
    svg("rect", { x: x(4.5), y: m.t - 8, width: x(9.5) - x(4.5), height: h - m.b - m.t + 8, fill: C.bgSoft }, s);
    if (!opt.mini) svg("text", { x: x(4.5) + 6, y: m.t - 12, class: "reflabel" }, s).textContent = "Dry season, May–Sep";
    const tk = JB.ticks(dom[0], dom[1], 5), dec = Math.max(0, -Math.floor(Math.log10(tk[1] - tk[0]) + 1e-9));
    for (const v of tk) {
      svg("line", { x1: m.l, x2: w - m.r, y1: y(v), y2: y(v), stroke: v === 0 ? C.axis : C.rule }, s);
      if (!opt.mini) svg("text", { x: m.l - 7, y: y(v), dy: "0.32em", "text-anchor": "end", class: "axis-label" }, s).textContent = num(v, dec);
    }
    const tight = x(2) - x(1) < 30;   // initials when a month is narrower than its three-letter name
    if (!opt.mini) for (let k = 1; k <= 12; k++) svg("text", { x: x(k), y: h - m.b + 16, "text-anchor": "middle", class: "axis-label" }, s).textContent = tight ? MON[k - 1][0] : MON[k - 1];
    const band = svg("rect", { y: m.t - 8, height: h - m.b - m.t + 8, width: x(1) - x(0), fill: "rgba(37,125,224,0.06)", opacity: 0 }, s);
    for (let k = 1; k <= 12; k++) {
      const cx = x(k), i = k - 1;
      if (k === 12) {
        svg("path", { d: `M${cx},${y(0) - 6}L${cx + 6},${y(0)}L${cx},${y(0) + 6}L${cx - 6},${y(0)}Z`, fill: C.ref, stroke: "#fff", "stroke-width": 2 }, s);
        continue;
      }
      svg("line", { x1: cx, x2: cx, y1: y(S.lo[i]), y2: y(S.hi[i]), stroke: C.blue, "stroke-width": 1.5, "stroke-linecap": "round" }, s);
      svg("circle", { cx, cy: y(S.est[i]), r: opt.mini ? 3.5 : 4.5, fill: C.blue, stroke: "#fff", "stroke-width": 2 }, s);
    }
    if (opt.mini) return;
    for (let k = 1; k <= 12; k++) {
      const i = k - 1;
      const hit = svg("rect", { x: x(k - 0.5), y: m.t - 8, width: x(1) - x(0), height: h - m.b - m.t + 8, fill: "transparent", tabindex: 0 }, s);
      const show = (pt) => {
        band.setAttribute("x", x(k - 0.5)); band.setAttribute("opacity", 1);
        const rows = k === 12 ? [{ label: "Reference month", value: "0 by construction" }]
          : [{ label: "Change", value: `${num(S.est[i], o.d)} ${o.unit}`, color: C.blue },
             { label: "95% interval", value: `${num(S.lo[i], o.d)} to ${num(S.hi[i], o.d)}` }];
        rows.push({ label: "Mean, 2005–07", value: `${num(S.mean_pre[i], o.d)} ${o.unit}` });
        JB.showTip({ head: MONTH[i], rows }, pt);
      };
      hit.addEventListener("pointermove", (e) => show({ x: e.clientX, y: e.clientY }));
      hit.addEventListener("focus", () => { const r = hit.getBoundingClientRect(); show({ x: r.left + r.width / 2, y: r.top + 40 }); });
      const off = () => { band.setAttribute("opacity", 0); JB.hideTip(); };
      hit.addEventListener("pointerleave", off); hit.addEventListener("blur", off);
    }
  }

  JB.register("notill-monthly", async (host) => {
    const { d } = await load();
    const byOut = new Map(d.monthly.map((S) => [S.outcome, S]));
    let cur = "mcd64a1";
    host.replaceChildren();
    const seg = el("div", "seg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Outcome");
    const unit = el("p", "fig-notes"); unit.style.margin = "0.75rem 0 0.5rem";
    const box = el("div", "chart");
    for (const key of Object.keys(OUT)) {
      // a short label for narrow screens; the line under the toggle names the source in full
      const b = el("button"); b.type = "button"; b.dataset.k = key; b.setAttribute("aria-label", OUT[key].label);
      const lg = el("span", "seg-l", OUT[key].label), sh = el("span", "seg-s", OUT[key].short);
      lg.setAttribute("aria-hidden", "true"); sh.setAttribute("aria-hidden", "true"); b.append(lg, sh);
      b.addEventListener("click", () => { cur = key; render(); tv.refresh(); });
      seg.appendChild(b);
    }
    host.append(seg, unit, box);
    let width = 0;
    function render() {
      seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.k === cur)));
      unit.textContent = `${OUT[cur].long}. Change for a 10-point rise in the no-till share, relative to December.`;
      if (width) { box.replaceChildren(); monthly(box, byOut.get(cur), width); }
    }
    JB.onWidth(box, (w) => { width = w; render(); });
    const tv = JB.tableView(host.parentElement, () => {
      const S = byOut.get(cur), o = OUT[cur];
      return { caption: o.long, columns: ["Month", `Change (${o.unit})`, "95% interval", `Mean 2005–07 (${o.unit})`],
        rows: MONTH.map((mn, i) => [mn, i === 11 ? "0 (reference)" : num(S.est[i], o.d + 1), i === 11 ? "" : `${num(S.lo[i], o.d + 1)} to ${num(S.hi[i], o.d + 1)}`, num(S.mean_pre[i], o.d + 1)]) };
    });
  });

  JB.register("notill-mini", async (host) => {
    const { d } = await load();
    const S = d.monthly.find((s) => s.outcome === "mcd64a1");
    JB.onWidth(host, (w) => { host.replaceChildren(); monthly(host, S, w, { mini: true, h: host.clientHeight || 150, m: { t: 12, r: 6, b: 8, l: 6 } }); });
  });
})();
