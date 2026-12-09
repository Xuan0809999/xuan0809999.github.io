"use strict";
const $ = id => document.getElementById(id);
const names = ["A", "B", "C"];
const algOrder = ["rr", "least", "p2c"];
const algNames = { rr: "轮询 (RR)", least: "最少在途", p2c: "二选一 (P2C)" };
const colors = { rr: "#bf7643", least: "#29786d", p2c: "#d49a3a" };
const fixedStep = 1 / 30;

function scheduler() {
  return {
    lanes: Array.from({ length: 3 }, () => ({ job: null, queue: [] })),
    cursor: 0,
    completed: 0,
    times: [],
    marks: [],
    history: [],
    tracked: null,
  };
}

let tick, time, seed, seq, rate, credit, slowFactor, paused, view, machines, tracked, lastMetric, clockCarry = 0, lastFrame = 0;

function random() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
}

function count(lane) {
  return lane.queue.length + Number(!!lane.job);
}

function emit(trace = false) {
  const id = ++seq;
  const work = 0.22 + random() * 0.40;
  const choiceA = Math.floor(random() * 3);
  const choiceB = (choiceA + 1 + Math.floor(random() * 2)) % 3;
  if (trace) tracked = id;
  for (const key of algOrder) {
    const m = machines[key];
    let k = m.cursor;
    if (key === "least") {
      const min = Math.min(...m.lanes.map(count));
      for (let i = 0; i < 3; i++) {
        const q = (m.cursor + i) % 3;
        if (count(m.lanes[q]) === min) { k = q; break; }
      }
    } else if (key === "p2c") {
      k = count(m.lanes[choiceA]) <= count(m.lanes[choiceB]) ? choiceA : choiceB;
    }
    m.cursor = (k + 1) % 3;
    const job = { id, born: time, work, remaining: work, lane: k, start: null, end: null };
    m.lanes[k].queue.push(job);
    m.marks.push(job);
    if (trace) m.tracked = job;
  }
}

function quantile(vals, q) {
  return vals.length ? vals[Math.min(vals.length - 1, Math.ceil(vals.length * q) - 1)] : null;
}

function stat(m) {
  const vals = m.times.map(t => t.duration).sort((a, b) => a - b);
  return {
    n: vals.length,
    p50: quantile(vals, 0.50),
    p: quantile(vals, 0.95),
    p99: quantile(vals, 0.99),
    wait: m.lanes.reduce((s, l) => s + l.queue.length, 0),
  };
}

function advance() {
  credit += rate * fixedStep;
  while (credit >= 1) { credit -= 1; emit(); }
  tick++;
  time = tick * fixedStep;
  for (const m of Object.values(machines)) {
    m.lanes.forEach((l, i) => {
      let dt = fixedStep, offset = 0;
      const speed = i === 1 ? slowFactor : 1;
      while (dt > 1e-9) {
        if (!l.job) {
          if (!l.queue.length) break;
          l.job = l.queue.shift();
          l.job.start = Math.max(l.job.born, time - fixedStep + offset);
        }
        const used = Math.min(dt, l.job.remaining / speed);
        l.job.remaining -= used * speed;
        dt -= used;
        offset += used;
        if (l.job.remaining < 1e-8) {
          l.job.end = Math.max(l.job.start, time - fixedStep + offset);
          m.completed++;
          m.times.push({ end: l.job.end, duration: l.job.end - l.job.born });
          l.job = null;
        } else break;
      }
    });
    m.times = m.times.filter(v => v.end >= time - 30);
    m.marks = m.marks.filter(v => v.born >= time - 1.35);
    if (tick % 30 === 0) {
      const s = stat(m);
      m.history.push({ time, p: s.p, p50: s.p50, p99: s.p99 });
      m.history = m.history.filter(v => v.time > time - 30);
    }
  }
}

function markPreset(name) {
  document.querySelectorAll("[data-preset]").forEach(btn => {
    btn.setAttribute("aria-pressed", String(btn.dataset.preset === name));
  });
}

function reset(preset = "baseline") {
  time = 0; tick = 0; seed = 72026; seq = 0; rate = 5; credit = 0;
  slowFactor = 1; paused = false; view = $("viewMode").value || "rr";
  tracked = 0; lastMetric = -1; clockCarry = 0;
  machines = { rr: scheduler(), least: scheduler(), p2c: scheduler() };
  for (let i = 0; i < 120; i++) advance();
  $("rate").value = 5;
  markPreset(preset);
  $("controlState").textContent = "稳态基线：速率 5/s，三台服务器均以正常速度处理。";
  refresh(true);
}

function applyPreset(name) {
  if (name === "baseline") {
    reset("baseline");
    return;
  }
  markPreset(name);
  if (name === "avalanche") {
    rate = 9;
    slowFactor = 0.25;
    $("rate").value = 9;
    $("controlState").textContent = "B 节点慢查询雪崩：速率 9/s，B 降至 ¼ 速，对比 RR 积压与 Least / P2C 避险表现。";
  } else if (name === "surge") {
    rate = 10;
    slowFactor = 1;
    $("rate").value = 10;
    for (let i = 0; i < 18; i++) emit();
    $("controlState").textContent = "突发洪峰冲击：速率 10/s 并立即涌入 18 个突发请求。";
  } else if (name === "meltdown") {
    rate = 8;
    slowFactor = 0.125;
    $("rate").value = 8;
    $("controlState").textContent = "B 节点濒临熔断：速率 8/s，B 降至 ⅛ 速，观察尾延迟变化。";
  }
  paused = false;
  refresh(true);
}

function size(canvas) {
  const w = canvas.clientWidth, h = canvas.clientHeight, ratio = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const c = canvas.getContext("2d");
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { c, w, h };
}

function flowView() {
  const { c, w, h } = size($("scope"));
  if (!w || !h) return;
  const m = machines[view], sx = w * 0.11, split = w * 0.33, server = w * 0.75;
  const ys = [0.20, 0.50, 0.80].map(t => t * h), mid = ys[1], small = w < 420;
  const bg = c.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#16373a"); bg.addColorStop(0.65, "#1a4140"); bg.addColorStop(1, "#142e32");
  c.fillStyle = bg; c.fillRect(0, 0, w, h);
  for (let i = 0; i < w; i += 14) for (let j = 4; j < h; j += 14) {
    c.fillStyle = "#94bbaa35"; c.fillRect(i, j, 1.1, 1.1);
  }
  function label(str, x, y, color = "#bbd8ca", align = "left", font = small ? 10 : 12) {
    c.fillStyle = color; c.textAlign = align;
    c.font = "600 " + font + "px Consolas,'Microsoft YaHei',monospace";
    c.fillText(str, x, y);
  }
  function line(points, col, thick = 1) {
    c.beginPath();
    points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
    c.strokeStyle = col; c.lineWidth = thick; c.stroke();
  }
  const path = i => [[sx, mid], [split, mid], [split + w * 0.10, mid], [split + w * 0.21, ys[i]], [server - 7, ys[i]]];
  function dotOn(points, t, col) {
    const lens = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
    const total = lens.reduce((a, b) => a + b, 0);
    let travel = Math.max(0, Math.min(1, t)) * total;
    for (let i = 0; i < lens.length; i++) {
      if (travel <= lens[i] || i === lens.length - 1) {
        const u = lens[i] ? travel / lens[i] : 0;
        const x = points[i][0] + (points[i + 1][0] - points[i][0]) * u;
        const y = points[i][1] + (points[i + 1][1] - points[i][1]) * u;
        c.beginPath(); c.arc(x, y, col === "#ffcf70" ? 4.5 : 3.2, 0, 2 * Math.PI);
        c.fillStyle = col; c.fill(); break;
      }
      travel -= lens[i];
    }
  }
  for (let i = 0; i < 3; i++) {
    const l = m.lanes[i], y = ys[i], degraded = i === 1 && slowFactor < 1;
    const color = degraded ? (slowFactor <= 0.15 ? "#f07c5b" : "#f2aa69") : "#8ed6b6";
    line(path(i), "#5c8e81", 2);
    const sw = Math.min(107, w * 0.211), sh = 32;
    c.fillStyle = "#102e30"; c.fillRect(server, y - sh / 2, sw, sh);
    c.strokeStyle = color; c.strokeRect(server, y - sh / 2, sw, sh);
    label("SRV " + names[i], server + 6, y - 1, color, "left", small ? 10 : 12);
    const frac = l.job ? 1 - l.job.remaining / l.job.work : 0;
    c.fillStyle = "#365c55"; c.fillRect(server + 6, y + 6, sw - 12, 4);
    c.fillStyle = color; c.fillRect(server + 6, y + 6, (sw - 12) * Math.max(0, frac), 4);
    const slowTag = degraded ? (slowFactor <= 0.15 ? " · 1/8 速" : " · 慢速") : "";
    label("队列 " + l.queue.length + slowTag, server, y + 31, degraded ? "#efbf8a" : "#aac7b9");
    for (let j = 0; j < Math.min(9, l.queue.length); j++) {
      c.fillStyle = l.queue[j].id === tracked ? "#ffcf70" : color;
      c.fillRect(server - 12 - j * 4, y - 5, 2, 10);
    }
  }
  for (const job of m.marks) {
    const u = (time - job.born) / 0.75;
    if (u <= 1) dotOn(path(job.lane), u, job.id === tracked ? "#ffcf70" : "#b6efd2");
  }
  c.fillStyle = "#203f3d"; c.strokeStyle = "#c6d8b9"; c.lineWidth = 1.2;
  c.fillRect(sx - 12, mid - 9, 24, 18); c.strokeRect(sx - 12, mid - 9, 24, 18);
  line([[sx, mid + 9], [sx, mid + 13], [sx + 7, mid + 13]], "#c6d8b9");
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * i / 3, p = [split + 17 * Math.cos(a), mid + 17 * Math.sin(a)];
    i ? c.lineTo(...p) : c.moveTo(...p);
  }
  c.closePath(); c.fillStyle = "#e2ab74"; c.fill();
  label("LB", split, mid + 4, "#263a34", "center", 12);
  label("客户端", sx, mid + 33, "#d0dfcd", "center");
  label("调度器", split, mid + 33, "#e3bd85", "center");
}

function chart() {
  const { c, w, h } = size($("historyChart"));
  if (!w || !h) return;
  c.fillStyle = "#eff1e6"; c.fillRect(0, 0, w, h);
  const max = Math.max(1, ...Object.values(machines).flatMap(m => m.history.map(e => e.p || 0)));
  const limit = Math.ceil(max);
  const x = t => 26 + (w - 44) * (1 - (Math.floor(time) - t) / 30);
  const y = p => h - 18 - (h - 32) * p / limit;
  for (const p of [0, limit / 2, limit]) {
    c.strokeStyle = "#ccd6c7"; c.lineWidth = 1;
    c.beginPath(); c.moveTo(26, y(p)); c.lineTo(w - 8, y(p)); c.stroke();
    c.fillStyle = "#526c5a"; c.font = "9px monospace";
    c.fillText(p.toFixed(1), 2, y(p) + 3);
  }
  for (const key of algOrder) {
    c.strokeStyle = colors[key]; c.lineWidth = 2.4;
    c.setLineDash(key === "rr" ? [5, 3] : key === "p2c" ? [2, 2] : []);
    c.beginPath(); let pen = false;
    for (const pt of machines[key].history) {
      if (pt.p === null) { pen = false; continue; }
      pen ? c.lineTo(x(pt.time), y(pt.p)) : c.moveTo(x(pt.time), y(pt.p));
      pen = true;
    }
    c.stroke(); c.setLineDash([]);
  }
  c.fillStyle = "#4d6758"; c.font = "10px Consolas,monospace";
  c.fillText("−30 s", 27, h - 3); c.fillText("现在", w - 29, h - 3);
}

function formatSec(v) {
  return v === null ? "—" : v.toFixed(2) + " s";
}

function traceText(job) {
  if (!job) return "";
  const route = "服务器 " + names[job.lane] + " · ";
  if (job.end !== null) return route + "完成，用时 " + (job.end - job.born).toFixed(2) + " 秒（排队 " + (job.start - job.born).toFixed(2) + " 秒）";
  if (job.start !== null) return route + "正在处理，已排队 " + (job.start - job.born).toFixed(2) + " 秒";
  return route + "排队中，已等 " + Math.max(0, time - job.born).toFixed(1) + " 秒";
}

function refresh(force = false) {
  flowView();
  if (!force && Math.floor(time * 4) === lastMetric) return;
  lastMetric = Math.floor(time * 4);
  $("simClock").textContent = "T + " + String(Math.floor(time / 60)).padStart(2, "0") + ":" + String(Math.floor(time) % 60).padStart(2, "0");
  $("rateText").textContent = rate + " 个";
  $("scopeCaption").textContent = algNames[view] + (paused ? " · 已暂停" : " · 运行中");
  $("pause").textContent = paused ? "继续模拟" : "暂停模拟";
  $("slow").setAttribute("aria-pressed", String(slowFactor < 1));
  $("slow").textContent = slowFactor < 1 ? "恢复 B 服务器" : "放慢 B 服务器";
  const m = machines[view], s = stat(m);
  $("waiting").textContent = s.wait;
  $("finished").textContent = m.completed;
  $("p50").textContent = s.p50 === null ? "—" : s.p50.toFixed(2);
  $("p95").textContent = s.p === null ? "—" : s.p.toFixed(2);
  $("p99").textContent = s.p99 === null ? "—" : s.p99.toFixed(2);

  $("compare").replaceChildren(...algOrder.map(key => {
    const q = stat(machines[key]);
    const tr = document.createElement("tr");
    const cells = [algNames[key], String(q.wait), String(q.n), formatSec(q.p50), formatSec(q.p), formatSec(q.p99)];
    cells.forEach((val, idx) => {
      const td = document.createElement("td");
      td.textContent = val;
      if (idx === 0) { td.style.color = colors[key]; td.style.fontWeight = "700"; }
      tr.appendChild(td);
    });
    return tr;
  }));

  if (tracked) {
    $("traceRows").replaceChildren(...algOrder.map(key => {
      const div = document.createElement("div");
      div.className = "trace";
      const b = document.createElement("b");
      b.textContent = algNames[key];
      b.style.color = colors[key];
      div.append(b, document.createTextNode(traceText(machines[key].tracked)));
      return div;
    }));
  } else {
    $("traceRows").replaceChildren();
    $("trackStatus").textContent = "还没有追踪对象。";
  }
  chart();
}

$("historyChart").addEventListener("mousemove", e => {
  const c = $("historyChart"), tip = $("historyTip");
  const rect = c.getBoundingClientRect(), mx = e.clientX - rect.left;
  if (mx < 26 || mx > rect.width - 8) { tip.hidden = true; return; }
  const spanW = Math.max(1, rect.width - 44);
  const targetT = Math.floor(time) - 30 * (1 - (mx - 26) / spanW);
  const rrHist = machines.rr.history;
  if (!rrHist.length) { tip.hidden = true; return; }
  let bestIdx = 0, bestDist = Infinity;
  rrHist.forEach((pt, i) => {
    const d = Math.abs(pt.time - targetT);
    if (d < bestDist) { bestDist = d; bestIdx = i; }
  });
  const refTime = rrHist[bestIdx].time;
  const lines = ["T + " + refTime.toFixed(0) + " s 附近 P95"];
  for (const key of algOrder) {
    const entry = machines[key].history.find(h => Math.abs(h.time - refTime) < 0.6) || machines[key].history[bestIdx];
    lines.push(algNames[key] + ": " + (entry && entry.p !== null ? entry.p.toFixed(2) + " s" : "—"));
  }
  tip.textContent = lines.join("\n");
  tip.hidden = false;
  tip.style.left = Math.min(rect.width - 175, Math.max(8, mx + 10)) + "px";
  tip.style.top = "8px";
});
$("historyChart").addEventListener("mouseleave", () => { $("historyTip").hidden = true; });

$("restart").onclick = () => reset("baseline");
$("viewMode").onchange = () => { view = $("viewMode").value; refresh(true); };
$("rate").oninput = () => {
  rate = +$("rate").value;
  markPreset("");
  $("controlState").textContent = "当前速率 " + rate + "/s" + (slowFactor < 1 ? " · B 服务器降速运行中" : " · 三台服务器正常速度");
  refresh(true);
};
$("slow").onclick = () => {
  slowFactor = slowFactor < 1 ? 1 : 0.25;
  markPreset("");
  $("controlState").textContent = slowFactor < 1 ? "B 已降至 ¼ 速度。观察三种调度策略的排队数量。" : "B 已恢复正常速度。";
  refresh(true);
};
$("burst").onclick = () => {
  for (let i = 0; i < 12; i++) emit();
  markPreset("");
  $("controlState").textContent = "同一批 12 个突发请求已同时交给三种调度器。";
  refresh(true);
};
$("pause").onclick = () => { paused = !paused; clockCarry = 0; refresh(true); };
$("step").onclick = () => { paused = true; clockCarry = 0; for (let i = 0; i < 30; i++) advance(); refresh(true); };
$("track").onclick = () => {
  emit(true);
  $("trackStatus").textContent = "正在追踪请求 #" + tracked + " · 三组收到的工作量完全相同";
  refresh(true);
};
document.querySelectorAll("[data-preset]").forEach(btn => {
  btn.onclick = () => applyPreset(btn.dataset.preset);
});

function frame(ms) {
  const dt = lastFrame ? Math.min((ms - lastFrame) / 1000, 0.16) : 0;
  lastFrame = ms;
  if (!document.hidden && !paused) {
    clockCarry += dt;
    while (clockCarry >= fixedStep) { advance(); clockCarry -= fixedStep; }
    refresh();
  }
  requestAnimationFrame(frame);
}

reset("baseline");
window.addEventListener("resize", () => refresh(true));
requestAnimationFrame(frame);
