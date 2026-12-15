/* pmif.js: figures for "Integrated Fire Management using Planned Burning".
   Data: data/pmif/pmif.json (reserves, CS event study, synthetic-control paths), data/geo/brazil.json.
   The map, the reserve list and the synthetic-control explorer share one selection. */
(function () {
  "use strict";
  const { C, svg, num } = JB;
  const SEASON_LABEL = { total: "Full year", late: "Late dry season (Aug–Oct)", early: "Early dry season (Apr–Jul)" };
  const stars = (p) => (p < 0.01 ? "***" : p < 0.05 ? "**" : p < 0.1 ? "*" : "");

  let dataP = null;
  const load = () => dataP || (dataP = Promise.all([JB.json("data/pmif/pmif.json"), JB.json("data/geo/brazil.json")])
    .then(([d, geo]) => {
      const treated = d.reserves.features.filter((f) => f.properties.group === "treatment");
      const number = new Map(treated.map((f, i) => [f.properties.slug, i + 1]));
      d.sc.sort((a, b) => number.get(a.slug) - number.get(b.slug));
      return { d, geo, treated, number };
    }));

  const bus = new EventTarget();
  let selected = "mesas";
  const select = (slug) => { if (slug && slug !== selected) { selected = slug; bus.dispatchEvent(new Event("select")); } };

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /* ================================================================ map */
  JB.register("pmif-map", async (host) => {
    const { d, geo, treated, number } = await load();
    const donors = d.reserves.features.filter((f) => f.properties.group === "control");
    host.replaceChildren(); host.classList.add("map-grid");
    const left = el("div"), right = el("div");
    const legend = el("ul", "legend");
    legend.innerHTML = `<li><span class="key-dot" style="background:${C.orange}"></span>PMIF adopters (8), numbered by adoption</li>
      <li><span class="key-dot" style="background:${C.blue}"></span>Comparison reserves in the main design (30)</li>
      <li><span class="key-sq" style="background:#ebdfc4"></span>Cerrado biome</li>`;
    const box = el("div", "chart");
    left.append(legend, box);
    const list = el("ol", "reserve-list");
    list.setAttribute("aria-label", "PMIF adopters");
    for (const f of treated) {
      const p = f.properties, li = el("li"), b = el("button");
      b.type = "button"; b.dataset.slug = p.slug;
      b.append(el("span", "n", String(number.get(p.slug))), el("span", "nm", p.name), el("span", "yr", String(p.adopt)));
      b.addEventListener("click", () => select(p.slug));
      li.appendChild(b); list.appendChild(li);
    }
    right.appendChild(list);
    const hint = el("p", "fig-notes", "Select a reserve to see its synthetic control in Figure 3.");
    hint.style.marginTop = "0.75rem"; right.appendChild(hint);
    host.append(left, right);

    const bb = JB.bboxOf(geo.states.features);
    let markers = new Map();
    function draw(w) {
      const h = Math.round(Math.min(w * 0.98, 640));
      box.replaceChildren();
      const s = svg("svg", { width: w, height: h, role: "img",
        "aria-label": "Map of Brazil with the Cerrado biome shaded, eight PMIF adopter reserves and thirty comparison reserves" }, box);
      const P = JB.fit(bb, w, h, 6);
      const g0 = svg("g", {}, s);
      for (const f of geo.states.features) svg("path", { d: JB.pathD(f.geometry, P), fill: "#f1f1ef" }, g0);
      for (const f of geo.biomes.features) if (f.properties.biome === "cerrado") svg("path", { d: JB.pathD(f.geometry, P), fill: "#ebdfc4" }, g0);
      for (const f of geo.states.features) svg("path", { d: JB.pathD(f.geometry, P), fill: "none", stroke: "#ffffff", "stroke-width": 0.9 }, g0);
      const cb = JB.bboxOf(geo.biomes.features.filter((f) => f.properties.biome === "cerrado"));
      const lp = P([cb[0] + (cb[2] - cb[0]) * 0.18, cb[1] + (cb[3] - cb[1]) * 0.14]);
      svg("text", { x: lp[0], y: lp[1], class: "reflabel", "letter-spacing": "0.12em", fill: "#9a8a66" }, s).textContent = "CERRADO";

      const tip = (f, e) => {
        const p = f.properties;
        JB.showTip({ head: p.name, rows: [
          { label: p.group === "treatment" ? "PMIF adopter since" : "Role", value: p.group === "treatment" ? String(p.adopt) : "Comparison reserve" },
          { label: "Area", value: `${JB.int(p.area_km2)} km²` }] }, { x: e.clientX, y: e.clientY });
      };
      const gd = svg("g", {}, s);
      for (const f of donors) {
        svg("path", { d: JB.pathD(f.geometry, P), fill: C.blue, "fill-opacity": 0.45 }, gd);
        const c = P([f.properties.cx, f.properties.cy]);
        svg("circle", { cx: c[0], cy: c[1], r: 3.4, fill: C.blue, stroke: "#fff", "stroke-width": 1.5 }, gd);
        const hit = svg("circle", { cx: c[0], cy: c[1], r: 11, fill: "transparent" }, gd);
        hit.addEventListener("pointermove", (e) => tip(f, e)); hit.addEventListener("pointerleave", JB.hideTip);
      }
      const gt = svg("g", {}, s);
      markers = new Map();
      for (const f of treated) {
        svg("path", { d: JB.pathD(f.geometry, P), fill: C.orange, "fill-opacity": 0.9 }, gt);
      }
      for (const f of treated) {
        const p = f.properties, c = P([p.cx, p.cy]);
        const g = svg("g", { transform: `translate(${c[0].toFixed(1)},${c[1].toFixed(1)})`, tabindex: 0, role: "button",
                             "aria-label": `${p.name}, PMIF since ${p.adopt}`, style: "cursor:pointer" }, gt);
        const ring = svg("circle", { r: 10, fill: C.orange, stroke: "#fff", "stroke-width": 2 }, g);
        svg("text", { "text-anchor": "middle", dy: "0.35em", "font-size": 10.5, "font-weight": 600, fill: "#0b0b0b" }, g)
          .textContent = String(number.get(p.slug));
        svg("circle", { r: 14, fill: "transparent" }, g);
        g.addEventListener("pointermove", (e) => tip(f, e)); g.addEventListener("pointerleave", JB.hideTip);
        g.addEventListener("click", () => select(p.slug));
        g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(p.slug); } });
        markers.set(p.slug, ring);
      }
      sync();
    }
    function sync() {
      markers.forEach((ring, slug) => { const on = slug === selected; ring.setAttribute("stroke", on ? C.ink : "#fff"); ring.setAttribute("r", on ? 11.5 : 10); });
      list.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.slug === selected)));
    }
    bus.addEventListener("select", sync);
    JB.onWidth(box, draw);
    JB.tableView(host.parentElement, () => ({
      caption: "Reserves in the main design",
      columns: ["Reserve", "Role", "PMIF since", "Area (km²)"],
      rows: d.reserves.features.map((f) => { const p = f.properties; return [p.name, p.group === "treatment" ? "Adopter" : "Comparison", p.adopt ?? "", JB.int(p.area_km2)]; }),
    }));
  });

  /* ================================================================ event study */
  function esPanel(box, S, dom, w, opt = {}) {
    const h = opt.h || 250, m = opt.m || { t: 22, r: 8, b: 34, l: 36 };
    const s = svg("svg", { width: w, height: h, role: "img",
      "aria-label": `${SEASON_LABEL[S.season]}: event-study estimates from five years before to five years after adoption` }, box);
    const x = JB.linear([-5.6, 5.6], [m.l, w - m.r]), y = JB.linear(dom, [h - m.b, m.t]);
    const gGrid = svg("g", {}, s);
    for (const v of JB.ticks(dom[0], dom[1], 5)) {
      svg("line", { x1: m.l, x2: w - m.r, y1: y(v), y2: y(v), stroke: v === 0 ? C.axis : C.rule, "stroke-width": 1 }, gGrid);
      if (!opt.mini) svg("text", { x: m.l - 7, y: y(v), dy: "0.32em", "text-anchor": "end", class: "axis-label" }, gGrid).textContent = num(v, 0);
    }
    if (!opt.mini) {
      for (let e = -5; e <= 5; e++) svg("text", { x: x(e), y: h - m.b + 15, "text-anchor": "middle", class: "axis-label" }, s).textContent = e > 0 ? "+" + e : num(e, 0);
      svg("text", { x: (m.l + w - m.r) / 2, y: h - 3, "text-anchor": "middle", class: "axis-label" }, s).textContent = "Years since adoption";
    }
    svg("line", { x1: x(-0.5), x2: x(-0.5), y1: m.t - 6, y2: h - m.b, class: "refline" }, s);
    if (!opt.mini) svg("text", { x: x(-0.5) + 5, y: m.t - 9, class: "reflabel" }, s).textContent = "Adoption";
    const band = svg("rect", { y: m.t - 6, height: h - m.b - m.t + 6, width: x(1) - x(0), fill: C.bgSoft, opacity: 0 }, s);
    s.insertBefore(band, gGrid);
    const gP = svg("g", {}, s);
    for (const p of S.points) {
      const cx = x(p.e);
      if (p.e === -1) {
        svg("path", { d: `M${cx},${y(0) - 6}L${cx + 6},${y(0)}L${cx},${y(0) + 6}L${cx - 6},${y(0)}Z`, fill: C.ref, stroke: "#fff", "stroke-width": 2 }, gP);
        continue;
      }
      const pre = p.e < 0, col = pre ? C.blue : C.orange;
      svg("line", { x1: cx, x2: cx, y1: y(p.lo), y2: y(p.hi), stroke: col, "stroke-width": 1.5, "stroke-linecap": "round" }, gP);
      if (pre) svg("circle", { cx, cy: y(p.att), r: 4.5, fill: "#fff", stroke: col, "stroke-width": 2 }, gP);
      else svg("rect", { x: cx - 5, y: y(p.att) - 5, width: 10, height: 10, rx: 1.5, fill: col, stroke: "#fff", "stroke-width": 2 }, gP);
    }
    if (opt.mini) return s;
    for (const p of S.points) {
      const hit = svg("rect", { x: x(p.e - 0.5), y: m.t - 6, width: x(1) - x(0), height: h - m.b - m.t + 6, fill: "transparent", tabindex: 0 }, s);
      const show = (pt) => {
        band.setAttribute("x", x(p.e - 0.5)); band.setAttribute("opacity", 1);
        const rows = p.e === -1 ? [{ label: "Reference year", value: "0 by construction" }]
          : [{ label: "Estimate", value: `${num(p.att, 2)} pp`, color: p.e < 0 ? C.blue : C.orange },
             { label: "95% interval", value: `${num(p.lo, 1)} to ${num(p.hi, 1)}` },
             { label: "Standard error", value: num(p.se, 2) }];
        JB.showTip({ head: `${SEASON_LABEL[S.season]} · year ${p.e > 0 ? "+" + p.e : num(p.e, 0)}`, rows }, pt);
      };
      hit.addEventListener("pointermove", (e) => show({ x: e.clientX, y: e.clientY }));
      hit.addEventListener("focus", () => { const r = hit.getBoundingClientRect(); show({ x: r.left + r.width / 2, y: r.top + 40 }); });
      const off = () => { band.setAttribute("opacity", 0); JB.hideTip(); };
      hit.addEventListener("pointerleave", off); hit.addEventListener("blur", off);
    }
    return s;
  }
  function esDomain(seasons) {
    let lo = 0, hi = 0;
    for (const S of seasons) for (const p of S.points) { lo = Math.min(lo, p.lo); hi = Math.max(hi, p.hi); }
    return JB.niceDomain(lo, hi, 5);
  }

  JB.register("pmif-es", async (host) => {
    const { d } = await load();
    const seasons = d.eventstudy, dom = esDomain(seasons);
    host.replaceChildren();
    const legend = el("ul", "legend");
    legend.innerHTML = `<li><span class="key-ring" style="color:${C.blue}"></span>Before adoption</li>
      <li><span class="key-sq" style="background:${C.orange}"></span>After adoption</li>
      <li><span class="key-sq" style="background:${C.ref};transform:rotate(45deg) scale(0.85)"></span>Reference year, set to 0</li>
      <li><span class="key-line" style="color:${C.ink3};transform:rotate(90deg);width:12px"></span>95% interval, t(7)</li>`;
    const grid = el("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:1.25rem 1.75rem";
    host.append(legend, grid);
    const panels = seasons.map((S) => {
      const p = el("div"), hd = el("div");
      hd.style.cssText = "font-family:var(--sans);margin-bottom:0.25rem";
      const t = el("div", null, SEASON_LABEL[S.season]); t.style.cssText = "font-size:0.85rem;font-weight:600";
      const v = el("div"); v.style.cssText = "font-size:1.35rem;font-weight:600;letter-spacing:-0.01em";
      v.textContent = `${num(S.att, 2)} pp`;
      const se = el("span", null, ` (${num(S.se, 2)})${stars(S.p)}`); se.style.cssText = "font-size:0.85rem;font-weight:500;color:var(--ink-3)";
      v.appendChild(se);
      // a relative change is shown only where the estimate is distinguishable from zero
      const rel = S.p < 0.1 ? ` · ${num((100 * S.att) / S.baseline, 0)}%` : " · not distinguishable from zero";
      const b = el("div", null, `Pre-adoption mean ${num(S.baseline, 2)} pp${rel}`);
      b.style.cssText = "font-size:0.78rem;color:var(--ink-3)";
      hd.append(t, v, b);
      const box = el("div", "chart");
      p.append(hd, box); grid.appendChild(p);
      return { S, box };
    });
    for (const { S, box } of panels) JB.onWidth(box, (w) => { box.replaceChildren(); esPanel(box, S, dom, w); });
    JB.tableView(host.parentElement, () => ({
      caption: "Event-study estimates by season, percentage points",
      columns: ["Years since adoption", ...seasons.flatMap((S) => [SEASON_LABEL[S.season], "95% interval"])],
      rows: seasons[0].points.map((_, i) => [seasons[0].points[i].e,
        ...seasons.flatMap((S) => { const p = S.points[i]; return p.e === -1 ? ["0 (reference)", ""] : [num(p.att, 2), `${num(p.lo, 2)} to ${num(p.hi, 2)}`]; })]),
    }));
  });

  JB.register("pmif-mini", async (host) => {
    const { d } = await load();
    const S = d.eventstudy.find((s) => s.season === "total");
    JB.onWidth(host, (w) => { host.replaceChildren(); esPanel(host, S, esDomain([S]), w, { mini: true, h: host.clientHeight || 150, m: { t: 10, r: 4, b: 8, l: 4 } }); });
  });

  /* ================================================================ synthetic control explorer */
  JB.register("pmif-sc", async (host) => {
    const { d } = await load();
    const bySlug = new Map(d.sc.map((r) => [r.slug, r]));
    host.replaceChildren(); host.classList.add("sc-grid");
    const main = el("div"), side = el("div", "sc-side");
    const title = el("p", "sc-title");
    const legend = el("ul", "legend");
    legend.innerHTML = `<li><span class="key-line" style="color:${C.orange}"></span>Observed burned area</li>
      <li><span class="key-line dashed" style="color:${C.blue}"></span>Synthetic counterfactual</li>
      <li><span class="key-sq" style="background:rgba(244,114,48,0.22);width:14px"></span>Gap after adoption</li>`;
    const box = el("div", "chart");
    main.append(title, legend, box);
    const picker = el("div", "sc-picker"); picker.setAttribute("role", "group"); picker.setAttribute("aria-label", "Choose a reserve");
    side.appendChild(picker);
    host.append(main, side);

    for (const r of d.sc) {
      const b = el("button", "sc-chip"); b.type = "button"; b.dataset.slug = r.slug;
      b.append(el("span", "nm", r.name), el("span", "gp", `${num(r.avg_gap, 1)} pp · ${r.adopt}`));
      const w = 110, h = 30, s = svg("svg", { viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: "none", "aria-hidden": "true" }, b);
      const mx = Math.max(...r.observed, ...r.synthetic) || 1;
      const x = JB.linear([r.years[0], r.years[r.years.length - 1]], [1, w - 1]), y = JB.linear([0, mx], [h - 2, 2]);
      const line = (arr) => arr.map((v, i) => (i ? "L" : "M") + x(r.years[i]).toFixed(1) + "," + y(v).toFixed(1)).join("");
      svg("line", { x1: x(r.adopt - 0.5), x2: x(r.adopt - 0.5), y1: 0, y2: h, stroke: C.axis, "stroke-width": 1, "vector-effect": "non-scaling-stroke" }, s);
      svg("path", { d: line(r.synthetic), fill: "none", stroke: C.blue, "stroke-width": 1.2, "vector-effect": "non-scaling-stroke", "stroke-dasharray": "3 2" }, s);
      svg("path", { d: line(r.observed), fill: "none", stroke: C.orange, "stroke-width": 1.5, "vector-effect": "non-scaling-stroke" }, s);
      b.addEventListener("click", () => select(r.slug));
      picker.appendChild(b);
    }

    function draw(w) {
      const r = bySlug.get(selected) || d.sc[0];
      title.replaceChildren();
      const st = el("strong", null, r.name);
      const sub = el("span", null, ` · PMIF since ${r.adopt}`);
      const line2 = el("span");
      line2.style.display = "block";
      line2.textContent = `Average gap after adoption ${num(r.avg_gap, 2)} pp · in-space placebo p = ${num(r.placebo_p, 2)} · ${r.n_donors} donor reserves`;
      title.append(st, sub, line2);
      picker.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.slug === r.slug)));
      // on small screens the picker is one scrolling row: bring the chosen chip into it without moving the page
      if (picker.scrollWidth > picker.clientWidth + 1) {
        const on = picker.querySelector('[aria-pressed="true"]');
        if (on) picker.scrollTo({ left: on.offsetLeft - picker.offsetLeft - 16, behavior: JB.reducedMotion ? "auto" : "smooth" });
      }

      box.replaceChildren();
      const h = 330, m = { t: 22, r: 14, b: 30, l: 40 };
      const s = svg("svg", { width: w, height: h, role: "img",
        "aria-label": `${r.name}: observed and synthetic burned area, percent of reserve area, 2001 to 2024; PMIF from ${r.adopt}` }, box);
      const yrs = r.years, x = JB.linear([yrs[0] - 0.4, yrs[yrs.length - 1] + 0.4], [m.l, w - m.r]);
      const dom = JB.niceDomain(0, Math.max(...r.observed, ...r.synthetic) * 1.04, 5), y = JB.linear(dom, [h - m.b, m.t]);
      for (const v of JB.ticks(dom[0], dom[1], 5)) {
        svg("line", { x1: m.l, x2: w - m.r, y1: y(v), y2: y(v), stroke: v === 0 ? C.axis : C.rule }, s);
        svg("text", { x: m.l - 7, y: y(v), dy: "0.32em", "text-anchor": "end", class: "axis-label" }, s).textContent = num(v, 0) + (v === dom[1] ? "%" : "");
      }
      const step = w < 520 ? 4 : 2;
      for (const yr of yrs) if ((yr - 2001) % step === 0 || yr === 2024)
        svg("text", { x: x(yr), y: h - m.b + 16, "text-anchor": "middle", class: "axis-label" }, s).textContent = String(yr);
      const pts = (arr) => arr.map((v, i) => [x(yrs[i]), y(v)]);
      const k0 = Math.max(0, yrs.indexOf(r.adopt) - 1);
      const clipId = "scclip-" + Math.random().toString(36).slice(2, 8);
      const clip = svg("clipPath", { id: clipId }, svg("defs", {}, s));
      svg("rect", { x: x(r.adopt - 0.5), y: 0, width: w, height: h }, clip);
      svg("path", { d: JB.monoBand(pts(r.observed).slice(k0), pts(r.synthetic).slice(k0)), fill: C.orange, "fill-opacity": 0.16, "clip-path": `url(#${clipId})` }, s);
      svg("line", { x1: x(r.adopt - 0.5), x2: x(r.adopt - 0.5), y1: m.t - 8, y2: h - m.b, class: "refline" }, s);
      // the label sits right of the rule unless that would run past the plot, then left of it
      const ax = x(r.adopt - 0.5), flip = ax + 130 > w - m.r;
      svg("text", { x: flip ? ax - 5 : ax + 5, y: m.t - 10, "text-anchor": flip ? "end" : "start", class: "reflabel" }, s).textContent = `PMIF adoption, ${r.adopt}`;
      // observed first, the dashed counterfactual over it, so the pre-adoption fit shows both
      svg("path", { d: JB.monoPath(pts(r.observed)), fill: "none", stroke: C.orange, "stroke-width": 2, "stroke-linecap": "round" }, s);
      svg("path", { d: JB.monoPath(pts(r.synthetic)), fill: "none", stroke: C.blue, "stroke-width": 2, "stroke-dasharray": "6 4", "stroke-linecap": "round" }, s);
      for (const p of pts(r.observed)) svg("circle", { cx: p[0], cy: p[1], r: 3.2, fill: C.orange, stroke: "#fff", "stroke-width": 1.5 }, s);
      // crosshair
      const hair = svg("line", { y1: m.t - 6, y2: h - m.b, stroke: C.axis, "stroke-width": 1, opacity: 0 }, s);
      const dotO = svg("circle", { r: 5, fill: C.orange, stroke: "#fff", "stroke-width": 2, opacity: 0 }, s);
      const dotS = svg("circle", { r: 5, fill: C.blue, stroke: "#fff", "stroke-width": 2, opacity: 0 }, s);
      const over = svg("rect", { x: m.l, y: 0, width: w - m.l - m.r, height: h, fill: "transparent" }, s);
      over.addEventListener("pointermove", (e) => {
        const bx = s.getBoundingClientRect();
        const yr = Math.round(x.invert(e.clientX - bx.left)), i = yrs.indexOf(Math.max(yrs[0], Math.min(yrs[yrs.length - 1], yr)));
        const X = x(yrs[i]);
        hair.setAttribute("x1", X); hair.setAttribute("x2", X); hair.setAttribute("opacity", 1);
        dotO.setAttribute("cx", X); dotO.setAttribute("cy", y(r.observed[i])); dotO.setAttribute("opacity", 1);
        dotS.setAttribute("cx", X); dotS.setAttribute("cy", y(r.synthetic[i])); dotS.setAttribute("opacity", 1);
        const gap = r.observed[i] - r.synthetic[i];
        JB.showTip({ head: `${yrs[i]}${yrs[i] >= r.adopt ? " · after adoption" : ""}`, rows: [
          { label: "Observed", value: `${num(r.observed[i], 1)}%`, color: C.orange },
          { label: "Synthetic", value: `${num(r.synthetic[i], 1)}%`, color: C.blue, dashed: true },
          { label: "Gap", value: `${num(gap, 1, true)} pp` }] }, { x: e.clientX, y: e.clientY });
      });
      over.addEventListener("pointerleave", () => { [hair, dotO, dotS].forEach((n) => n.setAttribute("opacity", 0)); JB.hideTip(); });
    }
    let width = 0;
    JB.onWidth(box, (w) => { width = w; draw(w); });
    bus.addEventListener("select", () => { if (width) draw(width); tv.refresh(); });
    const tv = JB.tableView(host.parentElement, () => {
      const r = bySlug.get(selected);
      return { caption: `${r.name}: observed and synthetic burned area`,
        columns: ["Year", "Observed (% of area)", "Synthetic (% of area)", "Gap (pp)"],
        rows: r.years.map((yr, i) => [yr, num(r.observed[i], 2), num(r.synthetic[i], 2), num(r.observed[i] - r.synthetic[i], 2, true)]) };
    }, "Show the data for this reserve");
  });
})();
