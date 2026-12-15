/* smoke.js: HYSPLIT forward trajectories from high-emission Amazon fire detections,
   August to November 2019, drawn as an animated night map.

   Data: data/smoke/trajectories.bin (10% daily sample, 3-hourly points, delta-encoded),
         data/smoke/meta.json (daily counts for every trajectory), data/geo/brazil.json.
   Modes: "smoke-full" (paper page, with timeline), "smoke-ambient" (home band), "smoke-still" (thumbnail). */
(function () {
  "use strict";
  const SUB = 3;                  // upsample 3-hourly points to hourly (Catmull-Rom)
  const LEVELS = 6;               // fade steps along a trail
  const ALOFT = 20;               // height quanta of 100 m: above 2 km is outside the boundary layer
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const MON3 = MONTHS.map((m) => m.slice(0, 3));
  const T0 = Date.UTC(2019, 7, 1);
  const EMBER = [231, 102, 36], ASH = [178, 180, 184];

  let dataP = null;
  function load() {
    if (!dataP) dataP = Promise.all([JB.json("data/geo/brazil.json"), JB.json("data/smoke/meta.json"), JB.bin("data/smoke/trajectories.bin")])
      .then(([geo, meta, buf]) => ({ geo, meta, T: decode(buf, meta) }));
    return dataP;
  }

  function decode(buf, meta) {
    const dv = new DataView(buf), U = meta.unit_km, n = meta.n;
    const start = new Float64Array(n), len = new Uint16Array(n), reach = new Uint8Array(n), off = new Uint32Array(n);
    const raw = new Array(n); let o = 0, total = 0;
    for (let i = 0; i < n; i++) {
      start[i] = dv.getUint16(o, true); const m = dv.getUint8(o + 2); reach[i] = dv.getUint8(o + 3);
      let qx = dv.getInt16(o + 4, true), qy = dv.getInt16(o + 6, true); o += 8;
      const xs = new Float32Array(m), ys = new Float32Array(m), hs = new Uint8Array(m);
      xs[0] = qx * U; ys[0] = qy * U;
      for (let k = 1; k < m; k++) { qx += dv.getInt8(o); qy += dv.getInt8(o + 1); o += 2; xs[k] = qx * U; ys[k] = qy * U; }
      for (let k = 0; k < m; k++) hs[k] = dv.getUint8(o + k);
      o += m; raw[i] = [xs, ys, hs]; total += (m - 1) * SUB + 1;
    }
    if (o !== buf.byteLength) console.warn("smoke: decoded", o, "of", buf.byteLength, "bytes");
    const X = new Float32Array(total), Y = new Float32Array(total), A = new Uint8Array(total);
    let p = 0;
    for (let i = 0; i < n; i++) {
      const [xs, ys, hs] = raw[i], m = xs.length; off[i] = p; len[i] = (m - 1) * SUB + 1;
      for (let k = 0; k < m - 1; k++) {
        const a = Math.max(0, k - 1), d = Math.min(m - 1, k + 2);
        for (let s = 0; s < SUB; s++) {
          const t = s / SUB, t2 = t * t, t3 = t2 * t;
          const cr = (p0, p1, p2, p3) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
          X[p] = cr(xs[a], xs[k], xs[k + 1], xs[d]); Y[p] = cr(ys[a], ys[k], ys[k + 1], ys[d]);
          A[p] = (s < SUB / 2 ? hs[k] : hs[k + 1]) > ALOFT ? 1 : 0; p++;
        }
      }
      X[p] = xs[m - 1]; Y[p] = ys[m - 1]; A[p] = hs[m - 1] > ALOFT ? 1 : 0; p++;
    }
    return { n, start, len, reach, off, X, Y, A, dt: meta.step_h / SUB };
  }

  const lower = (arr, v) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; } return lo; };
  const dateOf = (h) => new Date(T0 + h * 3600e3);
  const fmtDate = (h) => { const d = dateOf(h); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };

  const CITY_ANCHOR = { "São Paulo": [-7, 12, "right"], "Rio de Janeiro": [7, 4, "left"], "Belo Horizonte": [7, 4, "left"],
                        "Curitiba": [-7, 4, "right"], "Porto Alegre": [-7, 4, "right"], "Manaus": [7, 4, "left"],
                        "Porto Velho": [-7, 4, "right"], "Brasília": [7, 4, "left"] };

  /* ------------------------------------------------------------------ map engine */
  function engine(stage, data, opt) {
    const base = document.createElement("canvas"), fx = document.createElement("canvas");
    base.setAttribute("aria-hidden", "true"); fx.setAttribute("aria-hidden", "true");
    stage.append(base, fx);
    const { geo, T } = data;
    const states = geo.states.features, biomes = geo.biomes.features, grat = geo.graticule.features;
    const bb = JB.bboxOf(states);
    const sseBB = JB.bboxOf(states.filter((f) => f.properties.sse));
    const amzBB = JB.bboxOf(biomes.filter((f) => f.properties.biome === "amazon"));
    const trailH = opt.trail || 30;
    let W = 0, H = 0, P = null, g = null, gb = null, active = 0;

    function layout() {
      W = stage.clientWidth; H = stage.clientHeight;
      if (!W || !H) return;
      const al = typeof opt.align === "function" ? opt.align(W, H) : (opt.align ?? 0.5);
      P = JB.fit(bb, W, H, opt.pad ?? 18, al);
      gb = JB.hidpi(base, W, H); g = JB.hidpi(fx, W, H);
      drawBase();
    }

    function drawBase() {
      const c = gb;
      c.fillStyle = "#0e0f11"; c.fillRect(0, 0, W, H);
      c.lineWidth = 1; c.strokeStyle = "rgba(255,255,255,0.045)";
      for (const f of grat) { c.beginPath(); JB.pathCtx(c, f.geometry, P); c.stroke(); }
      for (const f of states) { c.beginPath(); JB.pathCtx(c, f.geometry, P); c.fillStyle = f.properties.sse ? "#1e2126" : "#16181b"; c.fill(); }
      for (const f of biomes) if (f.properties.biome === "amazon") {
        c.beginPath(); JB.pathCtx(c, f.geometry, P); c.fillStyle = "rgba(120,175,135,0.065)"; c.fill(); }
      c.lineWidth = 0.7; c.strokeStyle = "#2a2e34";
      for (const f of states) { c.beginPath(); JB.pathCtx(c, f.geometry, P); c.stroke(); }
      c.lineWidth = 1.1; c.strokeStyle = "#555b65";
      c.beginPath(); for (const f of states) if (f.properties.sse) JB.pathCtx(c, f.geometry, P); c.stroke();
      if (opt.mode === "still") return;
      // region labels
      c.font = "600 10.5px Inter, system-ui, sans-serif"; c.fillStyle = "#7d828a"; c.textBaseline = "middle";
      const spaced = (s) => s.split("").join(" ");
      let q = P([(amzBB[0] + amzBB[2]) / 2 - 250, (amzBB[1] + amzBB[3]) / 2 + 150]);
      c.textAlign = "center"; c.fillText(spaced("AMAZON"), q[0], q[1]);
      const sp = geo.cities.find((ct) => ct.name === "São Paulo");
      q = P([sp.x + 330, sp.y - 330]);
      c.textAlign = "left"; c.fillText(spaced("SOUTH AND"), q[0], q[1] - 7); c.fillText(spaced("SOUTHEAST"), q[0], q[1] + 7);
      // cities
      // on a narrow map, Curitiba collides with São Paulo and Porto Velho sits under the fires
      const show = opt.mode === "ambient" ? ["São Paulo", "Rio de Janeiro", "Manaus"]
                 : W < 560 ? ["São Paulo", "Rio de Janeiro", "Belo Horizonte", "Porto Alegre", "Manaus"]
                 : ["São Paulo", "Rio de Janeiro", "Belo Horizonte", "Curitiba", "Porto Alegre", "Manaus", "Porto Velho"];
      c.font = "11px Inter, system-ui, sans-serif";
      for (const ct of geo.cities) if (show.includes(ct.name)) {
        const p = P([ct.x, ct.y]), a = CITY_ANCHOR[ct.name] || [7, 4, "left"];
        c.beginPath(); c.arc(p[0], p[1], 2.2, 0, 2 * Math.PI); c.fillStyle = "#d9d9d9"; c.fill();
        c.fillStyle = "#a6abb2"; c.textAlign = a[2]; c.textBaseline = "alphabetic"; c.fillText(ct.name, p[0] + a[0], p[1] + a[1]);
      }
    }

    function frame(tH) {
      if (!g) return;
      g.clearRect(0, 0, W, H);
      g.globalCompositeOperation = "lighter";
      g.lineCap = "round"; g.lineJoin = "round";
      const k = P.k, ox = P.ox, oy = P.oy, bx = P.bx, by = P.by;
      const sx = (x) => ox + (x - bx) * k, sy = (y) => oy + (by - y) * k;
      const paths = new Array(4 * LEVELS); for (let i = 0; i < paths.length; i++) paths[i] = new Path2D();
      const heads = new Path2D(), flashes = [];
      const { start, len, reach, off, X, Y, A, dt } = T;
      const lo = lower(start, tH - 340 - trailH), hi = lower(start, tH + 1e-6);
      active = 0;
      for (let i = lo; i < hi; i++) {
        const f = (tH - start[i]) / dt, last = len[i] - 1, o = off[i];
        if (f - trailH / dt > last) continue;
        if (f <= last) active++;
        const head = Math.min(f, last), tail = Math.max(0, f - trailH / dt);
        if (head <= tail) continue;
        for (let L = 0; L < LEVELS; L++) {
          const s0 = Math.max(tail, f - ((L + 1) * trailH) / dt / LEVELS), s1 = Math.min(head, f - (L * trailH) / dt / LEVELS);
          if (s1 <= s0) continue;
          const path = paths[(reach[i] * 2 + A[o + Math.min(last, Math.round(s1))]) * LEVELS + L];
          let k0 = Math.floor(s0), fr = s0 - k0, k1 = Math.min(k0 + 1, last);
          path.moveTo(sx(X[o + k0] + (X[o + k1] - X[o + k0]) * fr), sy(Y[o + k0] + (Y[o + k1] - Y[o + k0]) * fr));
          for (let s = k0 + 1; s < s1; s++) path.lineTo(sx(X[o + s]), sy(Y[o + s]));
          k0 = Math.floor(s1); fr = s1 - k0; k1 = Math.min(k0 + 1, last);
          path.lineTo(sx(X[o + k0] + (X[o + k1] - X[o + k0]) * fr), sy(Y[o + k0] + (Y[o + k1] - Y[o + k0]) * fr));
        }
        if (reach[i] && f <= last) {
          const k0 = Math.floor(f), fr = f - k0, k1 = Math.min(k0 + 1, last);
          const hx = sx(X[o + k0] + (X[o + k1] - X[o + k0]) * fr), hy = sy(Y[o + k0] + (Y[o + k1] - Y[o + k0]) * fr);
          heads.moveTo(hx + 1.4, hy); heads.arc(hx, hy, 1.4, 0, 2 * Math.PI);
        }
        const age = tH - start[i];
        if (age < 20) flashes.push(sx(X[o]), sy(Y[o]), 1 - age / 20);
      }
      // trails: oldest first, aloft dimmer, ember for parcels that reach the South/Southeast
      for (let r = 0; r < 2; r++) for (let a = 0; a < 2; a++) for (let L = LEVELS - 1; L >= 0; L--) {
        const fade = Math.pow(1 - L / LEVELS, 1.3) * (a ? 0.33 : 1);
        const col = r ? EMBER : ASH, alpha = fade * (r ? 0.9 : 0.2) * (opt.alpha ?? 1) * (r ? 1 : (opt.ash ?? 1));
        g.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${alpha.toFixed(3)})`;
        g.lineWidth = r ? 1.35 : 0.9;
        g.stroke(paths[(r * 2 + a) * LEVELS + L]);
      }
      g.fillStyle = "rgba(255,170,110,0.9)"; g.fill(heads);
      for (let j = 0; j < flashes.length; j += 3) {
        const x = flashes[j], y = flashes[j + 1], a = flashes[j + 2];
        g.beginPath(); g.arc(x, y, 5, 0, 2 * Math.PI); g.fillStyle = `rgba(255,150,60,${(0.10 * a).toFixed(3)})`; g.fill();
        g.beginPath(); g.arc(x, y, 1.6, 0, 2 * Math.PI); g.fillStyle = `rgba(255,225,170,${(0.85 * a).toFixed(3)})`; g.fill();
      }
      g.globalCompositeOperation = "source-over";
    }

    layout();
    return { layout, frame, get active() { return active; } };
  }

  /* ------------------------------------------------------------------ player (time, loop, visibility) */
  function player(stage, data, eng, opt) {
    const N = data.meta.days.length, endH = N * 24;
    const msPerDay = opt.msPerDay || 550;
    let t = opt.t0 ?? 0, playing = !JB.reducedMotion && opt.autoplay !== false, visible = false, raf = 0, last = 0;
    const subs = [];
    const emit = () => subs.forEach((fn) => fn(t, playing));
    function tick(now) {
      raf = 0;
      if (last && playing) t += ((now - last) / msPerDay) * 24;   // a frame left over from before a pause must not move time
      last = now;
      if (t >= endH) t = 0;
      eng.frame(t); emit();
      if (playing && visible) raf = requestAnimationFrame(tick); else last = 0;
    }
    const kick = () => { if (!raf && visible) raf = requestAnimationFrame(tick); };
    new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) kick(); }, { threshold: 0.05 }).observe(stage);
    document.addEventListener("visibilitychange", () => { if (document.hidden) { last = 0; } });
    JB.onWidth(stage, () => { eng.layout(); eng.frame(t); emit(); });
    return {
      get t() { return t; }, get playing() { return playing; }, endH, N,
      play() { playing = true; last = 0; kick(); emit(); },
      pause() { playing = false; last = 0; emit(); },
      seek(h) { t = Math.max(0, Math.min(endH - 1e-3, h)); eng.frame(t); emit(); },
      on(fn) { subs.push(fn); fn(t, playing); },
    };
  }

  /* the hour with the most parcels heading south: largest count of S/SE-bound launches over the previous six days */
  const peakHour = (meta) => {
    const r = meta.launched_reach; let best = 0, bi = 0;
    for (let i = 0; i < r.length; i++) { let s = 0; for (let j = Math.max(0, i - 5); j <= i; j++) s += r[j]; if (s > best) { best = s; bi = i; } }
    return bi * 24 + 12;
  };

  /* ------------------------------------------------------------------ full: paper figure with timeline */
  JB.register("smoke-full", async (el) => {
    const data = await load();
    const { meta } = data;
    el.replaceChildren();
    const stage = document.createElement("div"); stage.className = "stage";
    stage.setAttribute("role", "img");
    stage.setAttribute("aria-label", "Animated map of Brazil. Lines trace forward air-parcel trajectories from high-emission fire detections in the Amazon between August and November 2019; parcels that pass over the South or Southeast below 2 km are highlighted.");
    const hud = document.createElement("div"); hud.className = "hud";
    hud.innerHTML = `<div><div class="hud-date"></div><div class="hud-sub"></div></div>
      <ul class="legend">
        <li><span class="key-line" style="color:#e76624"></span>Crosses the South or Southeast below 2 km</li>
        <li><span class="key-line" style="color:#8f9297"></span>Other air parcels</li>
        <li><span class="key-dot" style="background:#ffe1aa"></span>Fire detection, launch point</li>
      </ul>`;
    stage.appendChild(hud);
    const tl = document.createElement("div"); tl.className = "timeline";
    const btn = document.createElement("button"); btn.className = "play"; btn.type = "button";
    const bars = document.createElement("div"); bars.className = "bars"; bars.tabIndex = 0;
    bars.setAttribute("role", "slider"); bars.setAttribute("aria-label", "Date");
    bars.setAttribute("aria-valuemin", "0"); bars.setAttribute("aria-valuemax", String(meta.days.length - 1));
    tl.append(btn, bars);
    el.append(stage, tl);

    const eng = engine(stage, data, { mode: "full", pad: 18 });
    const pl = player(stage, data, eng, { msPerDay: 520, t0: JB.reducedMotion ? peakHour(meta) : 20 * 24 });
    const dEl = hud.querySelector(".hud-date"), sEl = hud.querySelector(".hud-sub");
    const ICON_PLAY = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5v11l9-5.5z" fill="currentColor"/></svg>';
    const ICON_PAUSE = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5h3v11H3zM8 1.5h3v11H8z" fill="currentColor"/></svg>';
    btn.addEventListener("click", () => (pl.playing ? pl.pause() : pl.play()));

    // timeline: one bar per day, the part that reaches the South/Southeast in ember
    const N = meta.days.length, maxN = Math.max(...meta.launched);
    let sv = null, head = null, xOf = null;
    function drawTimeline() {
      const w = bars.clientWidth, h = 64, top = 4, bot = 16;
      bars.replaceChildren();
      sv = JB.svg("svg", { width: w, height: h, "aria-hidden": "true" }, bars);
      xOf = (d) => (d / N) * w;
      const y = JB.linear([0, maxN], [h - bot, top]);
      const bw = Math.max(1, w / N - (w / N > 4 ? 1 : 0));
      for (let i = 0; i < N; i++) {
        const tot = meta.launched[i], r = meta.launched_reach[i];
        if (!tot) continue;
        JB.svg("rect", { x: xOf(i), y: y(tot), width: bw, height: y(r) - y(tot), fill: "#3a3e45" }, sv);
        if (r) JB.svg("rect", { x: xOf(i), y: y(r), width: bw, height: (h - bot) - y(r), fill: "#e76624" }, sv);
      }
      meta.days.forEach((d, i) => {
        if (d.slice(8) === "01") {
          JB.svg("line", { x1: xOf(i), x2: xOf(i), y1: h - bot, y2: h - bot + 4, stroke: "#4a4f57" }, sv);
          JB.svg("text", { x: xOf(i) + 3, y: h - 3 }, sv).textContent = MON3[+d.slice(5, 7) - 1];
        }
      });
      head = JB.svg("line", { y1: 0, y2: h - bot, stroke: "#ffffff", "stroke-width": 1.5 }, sv);
    }
    JB.onWidth(bars, drawTimeline);
    pl.on((t, playing) => {
      dEl.textContent = fmtDate(t);
      sEl.textContent = `${JB.int(eng.active)} air parcels in flight · 10% sample`;
      btn.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
      btn.setAttribute("aria-label", playing ? "Pause animation" : "Play animation");
      if (head) { const x = xOf(t / 24); head.setAttribute("x1", x); head.setAttribute("x2", x); }
      bars.setAttribute("aria-valuenow", String(Math.floor(t / 24)));
      bars.setAttribute("aria-valuetext", fmtDate(t));
    });
    const dayAt = (e) => { const r = bars.getBoundingClientRect(); return Math.max(0, Math.min(N - 1e-3, ((e.clientX - r.left) / r.width) * N)); };
    let drag = false;
    bars.addEventListener("pointerdown", (e) => { drag = true; bars.setPointerCapture(e.pointerId); pl.seek(dayAt(e) * 24); });
    bars.addEventListener("pointerup", () => { drag = false; });
    bars.addEventListener("pointermove", (e) => {
      const d = dayAt(e); if (drag) pl.seek(d * 24);
      const i = Math.floor(d);
      JB.showTip({ head: fmtDate(i * 24), rows: [
        { label: "High-emission fire detections", value: JB.int(meta.launched[i]) },
        { label: "Cross the South/Southeast", value: JB.int(meta.launched_reach[i]), color: "#e76624" }] },
        { x: e.clientX, y: e.clientY });
    });
    bars.addEventListener("pointerleave", JB.hideTip);
    bars.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 24, ArrowUp: 24, ArrowLeft: -24, ArrowDown: -24, PageUp: 168, PageDown: -168 }[e.key] || 0;
      if (step) { e.preventDefault(); pl.pause(); pl.seek(Math.max(0, Math.min(N - 1, Math.floor(pl.t / 24) + step / 24)) * 24 + 12); }
      if (e.key === "Home" || e.key === "End") { e.preventDefault(); pl.pause(); pl.seek((e.key === "Home" ? 0 : N - 1) * 24 + 12); }
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); pl.playing ? pl.pause() : pl.play(); }
    });

    JB.tableView(el.parentElement.querySelector(".fig-body") || el.parentElement, () => ({
      caption: "High-emission fire detections per day, August to November 2019",
      columns: ["Date", "High-emission fire detections", "Of which cross the South/Southeast below 2 km"],
      rows: meta.days.map((d, i) => [d, JB.int(meta.launched[i]), JB.int(meta.launched_reach[i])]),
    }));
  });

  /* ------------------------------------------------------------------ ambient: home page band */
  JB.register("smoke-ambient", async (el) => {
    const data = await load();
    const eng = engine(el, data, { mode: "ambient", pad: 26, align: (w, h) => (w / h > 1.5 ? 0.9 : 0.5) });
    const pl = player(el, data, eng, { msPerDay: 700, t0: 18 * 24 });
    const band = el.closest(".feature"), dEl = band && band.querySelector(".hud-date");
    if (dEl) pl.on((t) => { dEl.textContent = fmtDate(t); });
    if (JB.reducedMotion) pl.seek(peakHour(data.meta));
  });

  /* ------------------------------------------------------------------ still: thumbnail */
  JB.register("smoke-still", async (el) => {
    const data = await load();
    const eng = engine(el, data, { mode: "still", pad: 4, trail: 96, alpha: 0.6, ash: 0.45 });
    const t = peakHour(data.meta);
    JB.onWidth(el, () => { eng.layout(); eng.frame(t); });
  });
})();
