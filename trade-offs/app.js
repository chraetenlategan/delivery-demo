// The page: the desk with its map, the prices, the equations, the simplex steps and the made-up days.
"use strict";
const E = Engine, S = Simplex, K = KNOWN, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const goal = Object.fromEntries(E.GOALS.map((g) => [g.key, g])), keys = Object.keys(goal);
const balanced = K.plans[K.balanced], alone = Object.fromEntries(keys.map((k) => [k, K.plans[K.alone[k]]]));
const best = {}, worst = {};
for (const k of keys) {
  const all = [balanced, ...Object.values(alone)].map((p) => p.m[k]);
  best[k] = goal[k].better === "more" ? Math.max(...all) : Math.min(...all);
  worst[k] = goal[k].better === "more" ? Math.min(...all) : Math.max(...all);
}
const score = (k, v) => Math.max(0, Math.min(100, (v - worst[k]) / (best[k] - worst[k]) * 100)); // 100 is as good as it gets
const now = { weights: { ...E.BALANCED }, day: { ...E.DAY }, closed: [], plan: null, chosen: null };
let stops = [], trucks = [], lanes = [];
const sameDay = () => !now.closed.length && Object.keys(E.DAY).every((k) => now.day[k] === E.DAY[k]);

/* ---------- Asking the worker, one question at a time ---------- */
const worker = startWorker();
function startWorker() {
  try { return new Worker("worker.js"); } catch { // a browser refuses this for a file opened by double-clicking, so the page does the search itself
    return {
      postMessage({ id, job, turns }) {
        const say = (n, done) => this.onmessage({ data: { id, plan: E.solve({ ...job, turns: n }), done } });
        setTimeout(() => { // first show that it is busy
          if (job.starts && job.starts.length) say(0, !turns);
          if (turns) setTimeout(() => say(turns, true), 50);
        }, 50);
      },
    };
  }
}
let asked = 0, working = false, waiting = null, answer = () => {};
function ask(job, then) {
  waiting = { job, then };
  if (!working) send();
}
function send() {
  const { job, then } = waiting;
  waiting = null, working = true, answer = then;
  worker.postMessage({ id: ++asked, ...job });
  $("busy").textContent = "Looking for a better plan…";
  $("busy").classList.add("on");
}
worker.onmessage = ({ data }) => {
  if (!waiting) answer(data.plan, data.done);
  if (!data.done) return;
  working = false;
  if (waiting) send(); else $("busy").classList.remove("on");
};
worker.onerror = () => { $("busy").textContent = "The search stopped. Load this page again."; $("busy").classList.add("on"); };

// Known plans, put on the trucks that are there today.
function starts() {
  const was = E.makeTrucks(E.DAY), is = E.makeTrucks(now.day);
  const from = [...(now.plan ? [{ plan: now.plan.plan, own: true }] : []), ...K.plans];
  return from.map(({ plan, own }) => {
    if (own && plan.length === is.length || sameDay()) return plan;
    const left = { big: [], middle: [], small: [] };
    plan.forEach((trips, t) => (own ? trucks : was)[t] && left[(own ? trucks : was)[t].size].push(trips));
    return is.map((t) => left[t.size].shift() || [[], []]);
  });
}
function improve(round = 1) { // three rounds, each from the best so far; a new change of the desk goes first
  const { weights, day, closed } = now, same = sameDay();
  ask({ job: { weights: { ...weights }, day: { ...day }, closed: [...closed], starts: starts(), heatUp: same ? 2 : [8, 5, 3][round - 1], seed: round }, turns: same ? 3000 : 6000 }, (plan, done) => {
    if (round === 1 || plan.z < now.plan.z - 1e-6) put(plan);
    if (done && round < 3) setTimeout(() => { if (!waiting && !working && now.weights === weights && now.day === day && key(now) === was) improve(round + 1); });
  });
  const was = key(now);
}
const key = (n) => JSON.stringify([n.weights, n.day, n.closed]);
function open(known, key) { // a plan that is known already, with its own weights
  Object.assign(now, { weights: { ...known.weights }, day: { ...E.DAY }, closed: [] });
  limits.forEach((l) => l.slider.put(now.day[l.key]));
  faders();
  ask({ job: { weights: now.weights, starts: [known.plan] }, turns: 0 }, (plan) => put(plan, key));
}

/* ---------- The desk ---------- */
const desk = {};
for (const g of E.GOALS) {
  const box = document.createElement("div"), k = g.key;
  box.className = "fader";
  box.innerHTML = `<label for="f-${k}">${g.name}</label><div class="slide"><input type="range" id="f-${k}" min="0" max="10" step="0.5" aria-describedby="v-${k}"></div>
    <div class="meter" aria-hidden="true">${"<i></i>".repeat(12)}</div><div class="value" id="v-${k}"><b></b><small></small></div><button class="solo" type="button" aria-pressed="false">Only this</button>`;
  $("faders").append(box);
  const [input, meter, value, small, solo] = ["input", ".meter", ".value b", ".value small", ".solo"].map((s) => box.querySelector(s));
  desk[k] = { input, meter, value, small, solo };
  meter.style.setProperty("--was", score(k, balanced.m[k]));
  input.addEventListener("input", () => { now.weights[k] = Math.max(0.1, +input.value); solos(); improve(); });
  solo.addEventListener("click", () => sameDay() ? open(alone[k]) : (now.weights = E.only(k), faders(), improve()));
  solo.setAttribute("aria-label", `Only this: ${g.name.toLowerCase()}`);
  tell(meter, () => `${g.out}: ${show[k](now.plan.m[k])}\nThe best found is ${show[k](best[k])}\nthe worst here ${show[k](worst[k])}\nThe white line is a bit of everything`);
}
$("faders").insertAdjacentHTML("afterend", '<p class="metersays">The fader says how much a goal counts. The light beside it shows how good the day is at that goal: full is as good as it gets. The white line is where it stood with a bit of everything.</p>');
const solos = () => keys.forEach((k) => desk[k].solo.setAttribute("aria-pressed", now.weights[k] >= 9 && keys.every((j) => j === k || now.weights[j] < 0.5)));
function faders() { keys.forEach((k) => { desk[k].input.value = now.weights[k] < 0.5 ? 0 : now.weights[k]; }); solos(); }
$("reset").addEventListener("click", () => open(balanced));

const limits = [
  { key: "big", name: "Big trucks (8 tons)", min: 0, max: 8, step: 1 }, { key: "middle", name: "Middle trucks (5 tons)", min: 0, max: 8, step: 1 }, { key: "small", name: "Small trucks (2.5 tons)", min: 0, max: 8, step: 1 },
  { key: "docks", name: "Trucks loading at once", min: 1, max: 8, step: 1 }, { key: "deliverBy", name: "Last delivery at", min: 780, max: 1140, step: 30, text: clockOf },
  { key: "busy", name: "Order weight, usual is 100%", min: 50, max: 150, step: 10, text: (v) => v + "%" }, { key: "diesel", name: "Diesel, rand a litre", min: 10, max: 60, step: 1 }, { key: "wage", name: "Wages, rand an hour", min: 40, max: 400, step: 5 },
];
for (const l of limits) l.slider = slider($("limitgrid"), { ...l, value: now.day[l.key], text: l.text || String, change: (v) => {
  now.day[l.key] = v;
  if (l.key === "deliverBy") now.day.back = v + 90;
  improve();
} });

function put(plan, key) {
  now.plan = plan;
  stops = E.makeStops(plan.day.busy);
  trucks = E.makeTrucks(plan.day);
  if (now.chosen !== null && !(plan.did[now.chosen] && plan.did[now.chosen].trips)) now.chosen = null;
  $("intro-count").textContent = `${stops.length} customers and ${trucks.length} trucks`;
  const moved = [];
  for (const k of keys) {
    const { meter, value, small } = desk[k], v = plan.m[k], more = v - balanced.m[k], good = goal[k].better === "more" ? more > 0 : more < 0;
    [...meter.children].forEach((i, n) => i.classList.toggle("lit", score(k, v) >= (n + 0.5) / 12 * 100));
    value.textContent = show[k](v);
    const size = Math.abs(more) / Math.abs(best[k] - worst[k]), word = { early: ["earlier", "later"], sure: ["less", "more"] }[k] || ["less", "more"];
    small.className = size < 0.03 ? "" : good ? "better" : "worse";
    small.textContent = size < 0.03 ? "same as at the start" : `${apart[k](Math.abs(more))} ${word[+(more > 0)]}`;
    if (size >= 0.03) moved.push({ k, good, size, text: `${goal[k].out.toLowerCase()} ${show[k](v)}` });
  }
  const said = (good) => moved.filter((m) => m.good === good).sort((a, b) => b.size - a.size).slice(0, 3).map((m) => m.text).join(", ");
  const left = plan.left.length ? `${plan.left.length} ${plan.left.length === 1 ? "order doesn't" : "orders don't"} fit. ` : "";
  $("verdict").textContent = left + (!moved.length ? keys.every((k) => plan.weights[k] === balanced.weights[k]) ? "This is the plan with a bit of everything. Push a fader." : "The same plan is still the best. Push further, or turn another goal down." : `${said(true) ? "Better: " + said(true) + ". " : ""}${said(false) ? "Worse: " + said(false) + "." : ""}`);
  journeys();
  drawMap();
  drawDay();
  drawEquations();
  drawScatter();
  roadDays();
  tick();
}

/* ---------- The map and the day ---------- */
const mix = (a, b, t) => a + (b - a) * t, look = { highway: [7, "#b4b5ba", ""], main: [4, "#c3c4c8", ""], holes: [4, "#a9aaaf", "9 7"], gravel: [4, "#a9aaaf", "1 8"] };
let legs = [], moving = [], shops = [], minute = 480, playing = !calm;
const spot = (s) => s ? stops[s - 1] : { x: E.TOWNS[0][1], y: E.TOWNS[0][2] };
function line(a, b, leg) { // the points of a leg, with how far along each one is
  const points = [[spot(a).x, spot(a).y]], A = a ? stops[a - 1].node : 0, B = b ? stops[b - 1].node : 0;
  if (A !== B) {
    points.push([E.TOWNS[A][1], E.TOWNS[A][2]]);
    for (const [id, forward] of leg.edges) for (let k = 1; k <= 14; k++) points.push(E.curve(E.EDGES[id].from, E.EDGES[id].bend, E.EDGES[id].to, forward ? k / 14 : 1 - k / 14));
  }
  points.push([spot(b).x, spot(b).y]);
  let long = 0;
  const at = points.map((p, i) => (long += i ? Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0));
  return { points, at, long };
}
function journeys() {
  const { plan } = now;
  legs = E.legsFor(stops, plan.weights, plan.day, plan.closed);
  lanes = plan.did.map((d, t) => {
    const parts = [];
    for (const trip of d ? d.times : []) {
      parts.push({ kind: "load", from: trip.load, to: trip.leave });
      let at = 0, clock = trip.leave;
      for (const s of trip.stops) {
        parts.push({ kind: "drive", from: clock, to: s.arrive, ...line(at, s.id, legs[at][s.id]), a: at, b: s.id }, { kind: "drop", from: s.arrive, to: s.done, stop: s.id });
        at = s.id, clock = s.done;
      }
      parts.push({ kind: "drive", from: clock, to: trip.back, ...line(at, 0, legs[at][0]), a: at, b: 0 });
    }
    return { t, parts, d };
  });
}
function where({ parts }) {
  let last = [spot(0).x, spot(0).y];
  for (const p of parts) {
    if (minute < p.from) return last;
    if (p.kind === "drive") {
      if (minute >= p.to) { last = p.points[p.points.length - 1]; continue; }
      const far = (minute - p.from) / Math.max(0.01, p.to - p.from) * p.long, i = Math.max(1, p.at.findIndex((v) => v >= far));
      const part = (far - p.at[i - 1]) / Math.max(1e-6, p.at[i] - p.at[i - 1]);
      return [mix(p.points[i - 1][0], p.points[i][0], part), mix(p.points[i - 1][1], p.points[i][1], part)];
    }
    if (minute < p.to) return last;
  }
  return last;
}
const visits = {};
function drawMap() {
  const map = clear($("map")), used = {}, { plan, chosen } = now, d = (e) => `M${e.from}Q${e.bend} ${e.to}`;
  for (const lane of lanes) for (const p of lane.parts) if (p.kind === "drive" && (chosen === null || chosen === lane.t)) for (const [id] of legs[p.a][p.b].edges) used[id] = (used[id] || 0) + 1;
  for (const e of E.EDGES) {
    const [wide, colour, dash] = look[e.kind], shut = plan.closed.includes(e.id);
    map.append(el("path", { d: d(e), class: "road", stroke: shut ? "#b3261e" : colour, "stroke-width": wide, "stroke-dasharray": shut ? "3 9" : dash || null }));
  }
  for (const e of E.EDGES) if (used[e.id]) map.append(el("path", { d: d(e), class: "flow", "stroke-width": chosen === null ? Math.min(3 + used[e.id] * 1.1, 13) : 6, opacity: 0.85 }));
  for (const e of E.EDGES) {
    const hit = el("path", { d: d(e), class: "road hit" }), shut = plan.closed.includes(e.id), names = `${E.TOWNS[e.a][0] || "Junction"} to ${E.TOWNS[e.b][0] || "junction"}`;
    press(hit, `${names}, ${shut ? "open this road" : "close this road"}`, () => shutRoad(e.id));
    tell(hit, `${names}\n${E.ROADS[e.kind].name}, ${e.km.toFixed(0)} km\n${used[e.id] ? `used ${used[e.id]} times` : "not used"}\nChoose to ${shut ? "open" : "close"} it`);
    map.append(hit);
  }
  for (const k in visits) delete visits[k];
  for (const lane of lanes) for (const p of lane.parts) if (p.kind === "drop") visits[p.stop] = { t: lane.t, arrive: p.from, done: p.to };
  if (chosen !== null) for (const p of lanes[chosen].parts) if (p.kind === "drive") for (const [a, b] of [[p.a, 0], [p.b, 1]]) {
    if (!a) continue;
    const s = stops[a - 1];
    map.append(el("line", { x1: s.x, y1: s.y, x2: E.TOWNS[s.node][1], y2: E.TOWNS[s.node][2], class: "flow", "stroke-width": 3 }));
  }
  shops = stops.map((s) => {
    const v = visits[s.id], c = el("circle", { cx: s.x, cy: s.y, r: 3 + Math.sqrt(s.kg) / 9, class: "shop" + (v ? "" : " left") + (chosen !== null && (!v || v.t !== chosen) ? " off" : "") });
    tell(c, `${s.name}\n${whole(s.kg)} kg, rated ${s.rating}${s.closes ? "\ncloses at 12:00" : ""}\n${v ? `truck ${v.t + 1} arrives at ${clockOf(v.arrive)}` : "doesn't fit today"}`);
    map.append(c);
    return { c, v };
  });
  E.TOWNS.forEach(([name, x, y]) => { if (name) map.append(el("text", { x, y: y - 34, class: "town" }, name)); });
  map.append(el("path", { d: `M${spot(0).x - 15} ${spot(0).y + 11}v-15l15 -10 15 10v15z`, fill: "#26272a", stroke: "#fff", "stroke-width": 2 }));
  moving = lanes.filter((l) => l.parts.length).map((l) => {
    const g = el("g", { class: "lorry" + (chosen === l.t ? " on" : chosen !== null ? " off" : "") }, [el("rect", { x: -13, y: -10, width: 26, height: 20, rx: 4 }), el("text", { y: 4.5 }, String(l.t + 1))]);
    g.addEventListener("click", () => choose(l.t));
    tell(g, () => `Truck ${l.t + 1}\n${doing(l)}`);
    map.append(g);
    return { g, l };
  });
  const names = { highway: "Highway", main: "Main road", holes: "Tar with potholes", gravel: "Gravel" };
  $("legend").innerHTML = Object.entries(look).map(([k, [w, c, dash]]) => `<span><svg viewBox="0 0 30 12"><line x1="3" x2="27" y1="6" y2="6" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${dash}"/></svg>${names[k]}</span>`).join("")
    + '<span><svg viewBox="0 0 30 12"><line x1="3" x2="27" y1="6" y2="6" stroke="#f8983c" stroke-width="8" stroke-linecap="round"/></svg>Used by trucks, thicker is more often</span>';
  const shut = plan.closed.length;
  $("closed-roads").innerHTML = shut ? `${shut} ${shut === 1 ? "road is" : "roads are"} closed. <button type="button">Open all roads</button>` : "Choose a road on the map to close it, for example after a flood.";
  if (shut) $("closed-roads").querySelector("button").onclick = () => { now.closed = []; improve(); };
}
function shutRoad(id) {
  const next = now.closed.includes(id) ? now.closed.filter((x) => x !== id) : [...now.closed, id], seen = new Set([0]);
  for (let turn = 0; turn < E.TOWNS.length; turn++) for (const e of E.EDGES) if (!next.includes(e.id) && (seen.has(e.a) || seen.has(e.b))) seen.add(e.a).add(e.b);
  $("limits").open = true;
  if (seen.size < E.TOWNS.length) { $("closed-roads").textContent = "That road can't be closed as well: a town would be cut off."; return; }
  now.closed = next;
  improve();
}
function doing({ parts, t }) {
  const p = parts.find((x) => minute >= x.from && minute < x.to), kg = trucks[t].kg / 1000;
  if (!parts.length) return "stays at the depot";
  if (!p) return minute < parts[0].from ? "waits to load" : minute >= parts[parts.length - 1].to ? "is back at the depot" : "waits for its next load";
  return p.kind === "load" ? `is loading (carries ${kg} tons)` : p.kind === "drop" ? `is unloading at ${stops[p.stop - 1].name}` : p.b ? `is on its way to ${stops[p.b - 1].name}` : "is driving back";
}
function choose(t) {
  now.chosen = now.chosen === t ? null : t;
  drawMap();
  drawDay();
  tick();
}
const span = [480, 1080];
function drawDay() {
  const box = clear($("gantt")), end = Math.max(1080, now.plan.day.back), pc = (v) => (v - 480) / (end - 480) * 100;
  span[1] = end;
  $("time").max = Math.ceil(now.plan.m.early);
  if (minute > $("time").max) minute = 480;
  box.insertAdjacentHTML("beforeend", `<div class="hours">${ticks(480, end, 5).filter((v) => v % 60 === 0).length ? [0, 1, 2, 3, 4].map((i) => `<span>${clockOf(480 + (end - 480) * i / 4)}</span>`).join("") : ""}</div>`);
  for (const l of lanes) {
    const b = document.createElement("button"), T = trucks[l.t], kg = l.d ? l.d.times.map((x) => x.kg) : [];
    b.type = "button";
    b.className = "lane" + (now.chosen === l.t ? " on" : "");
    b.setAttribute("aria-pressed", now.chosen === l.t);
    b.disabled = !l.parts.length;
    b.innerHTML = `<b>Truck ${l.t + 1}<small>${kg.length ? kg.map((x) => Math.round(x / T.kg * 100) + "%").join(", ") + " full" : "not needed"}</small></b><span class="bars">${l.parts.map((p) => `<i class="${p.kind}" style="left:${pc(p.from)}%;width:${pc(p.to) - pc(p.from)}%"></i>`).join("")}</span>`;
    b.addEventListener("click", () => choose(l.t));
    if (l.parts.length) tell(b, () => `Truck ${l.t + 1}, ${T.kg / 1000} tons\n${kg.map((x) => whole(x) + " kg").join(" and ")}\n${whole(l.d.km)} km\nback at ${clockOf(l.d.back)}`);
    box.append(b);
  }
  box.insertAdjacentHTML("beforeend", '<div class="now" id="now"></div>');
}
function tick() {
  $("clock").textContent = clockOf(minute);
  $("time").value = minute;
  $("time").setAttribute("aria-valuetext", clockOf(minute));
  for (const { g, l } of moving) { const [x, y] = where(l); g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`); }
  for (const { c, v } of shops) c.classList.toggle("done", !!v && minute >= v.done);
  const line = $("now");
  if (line) line.style.left = `calc(92px + (100% - 92px) * ${(minute - 480) / (span[1] - 480)})`;
  const l = now.chosen !== null && lanes[now.chosen];
  $("day-hint").textContent = l ? `Truck ${l.t + 1} ${doing(l)}. It drives ${whole(l.d.km)} km and is back at ${clockOf(l.d.back)}.` : "Choose a truck to follow it on the map.";
}
let before = 0, seen = true;
function run(time) {
  const gone = Math.min(100, time - before);
  before = time;
  if (playing && seen && now.plan) {
    minute += gone / 48;
    if (minute > now.plan.m.early + 25) minute = 480;
    tick();
  }
  requestAnimationFrame(run);
}
new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe($("map"));
function playIcon() { $("play").innerHTML = `<svg><use href="#i-${playing ? "pause" : "play"}"/></svg>`; $("play").setAttribute("aria-label", playing ? "Pause the day" : "Play the day"); }
$("play").addEventListener("click", () => { playing = !playing; playIcon(); });
$("time").addEventListener("input", () => { minute = +$("time").value; playing = false; playIcon(); tick(); });

/* ---------- What each goal costs the others ---------- */
function drawHeat() {
  const rows = [["A bit of everything", balanced], ...E.GOALS.map((g) => [g.name, alone[g.key], g.key])], tint = (x) => `rgb(${[248, 152, 60].map((c) => Math.round(255 - (255 - c) * x)).join(",")})`;
  $("heat").innerHTML = `<caption class="skip">Eight goals and what each does to the others</caption><thead><tr><th scope="col">Only this counts</th>${E.GOALS.map((g) => `<th scope="col" class="n" style="text-align:right">${g.out}</th>`).join("")}</tr></thead><tbody></tbody>`;
  for (const [name, p, key] of rows) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<th scope="row"><button type="button">${name}</button></th>` + keys.map((k) => {
      const lost = 1 - score(k, p.m[k]) / 100, more = Math.abs(p.m[k] - best[k]);
      return `<td style="background:${tint(lost * 0.95)}" class="${k === key ? "top1" : ""}">${show[k](p.m[k])}<small>${lost < 0.02 ? "the best" : `${apart[k](more)} ${k === "early" ? "later" : k === "sure" ? "less" : "more"}`}</small></td>`;
    }).join("");
    tr.querySelector("button").addEventListener("click", () => { open(p); $("desk").scrollIntoView(); });
    $("heat").tBodies[0].append(tr);
  }
}
for (const [id, first] of [["ax", "money"], ["ay", "early"]]) {
  $(id).innerHTML = E.GOALS.map((g) => `<option value="${g.key}"${g.key === first ? " selected" : ""}>${g.out}</option>`).join("");
  $(id).addEventListener("change", () => drawScatter());
}
function drawScatter() {
  const [a, b] = [$("ax").value, $("ay").value], sign = (k) => goal[k].better === "more" ? -1 : 1, all = K.plans.filter((p) => !p.left.length);
  const reach = (k) => { const v = [...all.map((p) => p.m[k]), now.plan.m[k]], low = Math.min(...v), high = Math.max(...v), room = (high - low) * 0.06 || 1; return [Math.max(0, low - room), k === "sure" ? Math.min(100.4, high + room) : high + room]; };
  const [x, y] = [reach(a), reach(b)], hours = ([lo, hi]) => Array.from({ length: 30 }, (_, i) => i * 60).filter((v) => v >= lo && v <= hi);
  const at = frame($("scatter"), { w: 640, h: 420, x, y, left: 92, topp: 34, xs: a === "early" ? hours(x) : undefined, ys: b === "early" ? hours(y) : undefined, xText: show[a], yText: show[b], xName: goal[a].out, yName: goal[b].out });
  const front = [...all].sort((p, q) => sign(a) * (p.m[a] - q.m[a]) || sign(b) * (p.m[b] - q.m[b])), line = [];
  for (const p of front) if (!line.length || sign(b) * (p.m[b] - line[line.length - 1].m[b]) < -1e-9) line.push(p);
  const top = new Set(line), svg = $("scatter");
  if (a !== b) svg.append(el("path", { d: line.map((p, i) => i ? `H${at.X(p.m[a])}V${at.Y(p.m[b])}` : `M${at.X(p.m[a])} ${at.Y(p.m[b])}`).join(""), fill: "none", stroke: "#d9720f", "stroke-width": 2 }));
  for (const p of [...all.filter((p) => !top.has(p)), ...line]) {
    const on = top.has(p), c = el("circle", { cx: at.X(p.m[a]), cy: at.Y(p.m[b]), r: on ? 6.5 : 4.5, fill: on ? "#d9720f" : "#b4b5ba", stroke: "#fff", "stroke-width": 1.5, style: "cursor:pointer" }), text = `${show[a](p.m[a])}, ${show[b](p.m[b])}`;
    tell(c, `${on ? "Can't be beaten" : "Beaten by another plan"}\n${goal[a].out}: ${show[a](p.m[a])}\n${goal[b].out}: ${show[b](p.m[b])}\nChoose to put it on the desk`);
    if (on) press(c, `Put the plan with ${text} on the desk`, () => open(p)); else c.addEventListener("click", () => open(p));
    svg.append(c);
  }
  const m = now.plan.m, X = at.X(m[a]), Y = at.Y(m[b]), left = X > 480;
  svg.append(el("circle", { cx: X, cy: Y, r: 11, fill: "none", stroke: "#26272a", "stroke-width": 2.5, "pointer-events": "none" }), el("text", { x: X + (left ? -17 : 17), y: Y - 9, class: "ink", "text-anchor": left ? "end" : "start", style: "paint-order:stroke;stroke:#fff;stroke-width:4px", "pointer-events": "none" }, "On the desk now"));
  $("scatter-note").textContent = a === b ? "Choose two different goals to see a trade-off." : `${all.length} plans. ${line.length === 1 ? "One plan is the best at both: these two goals don't fight each other." : `${line.length} of them can't be beaten on these two goals together.`}`;
}

/* ---------- The equations ---------- */
const frac = (a, b) => `<span class="frac"><span>${a}</span><span>${b}</span></span>`;
function drawEquations() {
  const { plan } = now, part = E.parts(plan.m, plan.weights), sum = Object.values(part).reduce((a, b) => a + b, 0), high = Math.max(...Object.values(part), 0.01);
  $("objective").innerHTML = `min Z = &sum;<sub>g</sub> <b>w<sub>g</sub></b> &middot; ${frac("f<sub>g</sub>(plan) &minus; best<sub>g</sub>", "worst<sub>g</sub> &minus; best<sub>g</sub>")} + 6 &middot; &sum;<sub>i</sub> r<sub>i</sub> &middot; (1 &minus; y<sub>i</sub>) = <b>${plan.z.toFixed(2)}</b><br><small>w is your fader, f is what the plan does. y is 1 when customer i gets the order, and r is higher for a better customer. Leaving an order behind costs so much that it only happens when there is no good place for it. Best and worst are round numbers close to the best and the worst plan, so every goal runs from about 0 to about 1.</small><small></small>`;
  const figure = { early: clockOf, fair: (v) => whole(v), sure: (v) => v.toFixed(1), trucks: (v) => v.toFixed(1), money: whole, fuel: whole, km: whole, roads: whole }, unit = { money: "rand", fuel: "litres", km: "km", early: "time", trucks: "trucks, and 0.1 for a second trip", sure: "customers with little time in hand", roads: "km", fair: "minutes" };
  const raw = { ...plan.m, sure: plan.m.risk, trucks: plan.m.trucks + 0.1 * (plan.m.trips - plan.m.trucks) };
  $("terms").innerHTML = `<thead><tr><th>Goal</th><th class="n">Weight w</th><th class="n">This plan f</th><th class="n">Best is about</th><th class="n">Worst is about</th><th>Measured in</th><th class="n">Adds to Z</th><th class="bar"></th></tr></thead><tbody>${keys.map((k) =>
    `<tr><td>${goal[k].out}</td><td class="n"><b>${+plan.weights[k].toFixed(1)}</b></td><td class="n">${figure[k](raw[k])}</td><td class="n">${figure[k](E.IDEAL[k])}</td><td class="n">${figure[k](E.IDEAL[k] + E.SPREAD[k])}</td><td>${unit[k]}</td><td class="n">${part[k].toFixed(2).replace("-", "\u2212")}</td><td class="bar"><i style="width:${Math.max(0, part[k] / high * 100)}%"></i></td></tr>`).join("")}
    <tr><td>Orders left behind</td><td></td><td class="n">${plan.left.length}</td><td class="n">0</td><td></td><td>orders</td><td class="n">${Math.max(0, plan.z - sum).toFixed(2)}</td><td></td></tr></tbody>`;
  const did = plan.did.map((d, t) => ({ ...d, t })).filter((d) => d.trips), trips = did.flatMap((d) => d.times.map((x) => ({ ...x, t: d.t, full: x.kg / trucks[d.t].kg })));
  const most = (list, by) => list.length ? list.reduce((a, b) => by(b) > by(a) ? b : a) : null, full = most(trips, (x) => x.full), drops = trips.flatMap((x) => x.stops.map((s) => ({ ...s, t: x.t })));
  const last = most(drops, (s) => s.done), shut = most(drops.filter((s) => stops[s.id - 1].closes), (s) => s.arrive), home = most(did, (d) => d.back), first = did.map((d) => d.times[0]), busy = Math.max(0, ...first.map((a) => first.filter((b) => b.load <= a.load && a.load < b.leave).length));
  const rows = [
    ["Every customer once, or named as left behind", "&sum;<sub>k</sub>&sum;<sub>j</sub> x<sub>ijk</sub> = y<sub>i</sub>", `${drops.length} of ${stops.length} delivered`, "", plan.left.length === 0 ? "kept" : "kept, some left"],
    ["What arrives somewhere also leaves", "&sum;<sub>i</sub> x<sub>ihk</sub> = &sum;<sub>j</sub> x<sub>hjk</sub>", "every truck comes back", "", "kept"],
    full && ["No truck carries more than it may", "&sum;<sub>i</sub> kg<sub>i</sub> &middot; y<sub>ik</sub> &le; Q<sub>k</sub>", `truck ${full.t + 1}: ${whole(full.kg)} of ${whole(trucks[full.t].kg)} kg`, `${whole(trucks[full.t].kg - full.kg)} kg`, full.full > 0.97],
    last && ["The last delivery is in time", "t<sub>i</sub> + unload<sub>i</sub> &le; T", `${clockOf(last.done)} of ${clockOf(plan.day.deliverBy)}`, lasts(plan.day.deliverBy - last.done), plan.day.deliverBy - last.done < 20],
    shut && ["A shop that closes at 12:00 gets it before", "t<sub>i</sub> &le; closes<sub>i</sub>", `${clockOf(shut.arrive)} of 12:00`, lasts(720 - shut.arrive), 720 - shut.arrive < 20],
    ["You can't be somewhere before you have driven there", "t<sub>j</sub> &ge; t<sub>i</sub> + unload<sub>i</sub> + drive<sub>ij</sub> &minus; M(1 &minus; x<sub>ijk</sub>)", "every leg", "", "kept"],
    home && ["Everybody is home in time", "back<sub>k</sub> &le; H", `${clockOf(home.back)} of ${clockOf(plan.day.back)}`, lasts(plan.day.back - home.back), plan.day.back - home.back < 20],
    ["Only so many trucks load at once", "&sum;<sub>k</sub> loading<sub>k</sub>(t) &le; D", `${busy} of ${plan.day.docks}`, `${plan.day.docks - busy}`, busy >= plan.day.docks],
    ["No more trucks than there are", "&sum;<sub>k</sub> used<sub>k</sub> &le; K", `${did.length} of ${trucks.length}`, `${trucks.length - did.length}`, did.length >= trucks.length],
    ["A road is driven or not, never half", "x<sub>ijk</sub> &isin; {0, 1}", "yes or no", "", "kept"],
  ].filter(Boolean);
  $("constraints").innerHTML = `<thead><tr><th>In words</th><th>As an equation</th><th>Closest to the limit now</th><th class="n">Left over</th><th></th></tr></thead><tbody>${rows.map(([a, b, c, d, e]) =>
    `<tr><td>${a}</td><td class="eq">${b}</td><td>${c}</td><td class="n">${d}</td><td>${typeof e === "string" ? `<span class="tag">${e}</span>` : e ? '<span class="tag tight">at the limit</span>' : '<span class="tag">room to spare</span>'}</td></tr>`).join("")}</tbody>`;
  $("unknowns").textContent = whole((stops.length + 1) * stops.length * trucks.length * 2);
}
$("search").addEventListener("click", () => {
  const { weights, day, closed } = now, seed = 1 + Math.floor(Math.random() * 1e6);
  $("trace-note").textContent = "Searching…";
  $("search").disabled = true;
  const known = now.plan;
  ask({ job: { weights, day, closed, seed }, turns: 5000 }, (plan) => {
    const t = plan.trace, high = t[0], low = Math.min(...t, known.z), at = frame($("trace"), { w: 640, h: 300, x: [0, plan.turns], y: [Math.max(0, low - (high - low) * 0.12), high], left: 52, topp: 26, xText: whole, yText: (v) => String(+v.toFixed(1)), xName: "Tries", yName: "Z of the best plan so far" });
    const X = (i) => at.X(Math.min(plan.turns, i * plan.turns / (t.length - 1)));
    $("trace").append(el("line", { x1: 52, x2: 624, y1: at.Y(known.z), y2: at.Y(known.z), stroke: "#26272a", "stroke-dasharray": "5 5" }), el("path", { d: t.map((z, i) => `${i ? "L" : "M"}${X(i)} ${at.Y(z)}`).join(""), fill: "none", stroke: "#d9720f", "stroke-width": 2.5 }),
      el("text", { x: 620, y: at.Y(known.z) - 7, "text-anchor": "end", class: "ink", style: "paint-order:stroke;stroke:#fff;stroke-width:4px" }, `On the desk: ${known.z.toFixed(2)}`));
    $("trace-note").textContent = `From ${high.toFixed(2)} to ${plan.z.toFixed(2)} in ${whole(plan.turns)} tries. ${plan.z < known.z - 0.005 ? "That beats the plan on the desk, so it is there now." : "The plan on the desk is still better: it had many more tries. Press again for other luck."}`;
    $("search").disabled = false;
    if (plan.z < known.z - 0.005) put(plan);
  });
});

/* ---------- Simplex ---------- */
const two = { tons: 30, dock: 2.2, big: 3000, small: 820 }, fleet = { goal: "money", tons: 100, big: 2, docks: 3 }, LETTER = ["x<sub>1</sub>", "x<sub>2</sub>"];
let which = "small", step = 0, lp = null;
const smallProblem = () => ({ c: [two.big, two.small], names: ["x1", "x2"], rows: [
  { a: [8, 2.5], sign: ">=", b: two.tons, name: "Tons to deliver" }, { a: [0.42, 0.25], sign: "<=", b: two.dock, name: "Hours at the loading position" }, { a: [1, 0], sign: "<=", b: 4, name: "Trips the big trucks can make" }, { a: [0, 1], sign: "<=", b: 7, name: "Trips the small trucks can make" }] });
function fleetNow() {
  const f = structuredClone(S.FLEET);
  f.areas.forEach((a) => { a.tons = +(a.tons * fleet.tons / 100).toFixed(1); });
  f.trucks[0].there = fleet.big, f.docks = fleet.docks;
  const p = S.fleetProblem(f, fleet.goal);
  p.label = p.names;
  p.names = p.c.map((_, j) => `x${j + 1}`);
  return p;
}
const sub = (name) => name.replace(/(\D+)(\d+)/, "$1<sub>$2</sub>"), num = (v) => { const r = Math.abs(v) >= 100 ? whole(v) : String(+v.toFixed(2)); return r === "-0" ? "0" : r.replace("-", "\u2212"); };
const terms = (a, skip = true) => a.map((v, j) => skip && Math.abs(v) < 1e-9 ? "" : `<b>${num(v)}</b>x<sub>${j + 1}</sub>`).filter(Boolean).join(" + ") || "0";
function solveLp(keep) {
  const p = which === "small" ? smallProblem() : fleetNow();
  lp = { p, r: S.simplex(p) };
  step = keep ? Math.min(step, lp.r.steps.length - 1) : 0;
  drawLp();
}
function sliders() {
  const box = clear($("lp-sliders"));
  const add = which === "small" ? [["tons", "Tons to deliver", 10, 45, 1, (v) => `${v} tons`], ["dock", "Hours to load", 1, 4, 0.1, (v) => `${v.toFixed(1)} hours`], ["big", "One trip with a big truck costs", 1000, 5000, 100, (v) => "R " + whole(v)], ["small", "One trip with a small truck costs", 300, 2000, 20, (v) => "R " + whole(v)]].map((x) => [two, ...x])
    : [["tons", "Tons to deliver, usual is 100%", 40, 160, 5, (v) => v + "%"], ["big", "Big trucks", 0, 6, 1, String], ["docks", "Loading positions", 1, 6, 1, String]].map((x) => [fleet, ...x]);
  for (const [from, key, name, min, max, stepBy, text] of add) slider(box, { name, min, max, step: stepBy, value: from[key], text, change: (v) => { from[key] = v; solveLp(true); } });
  if (which === "fleet") {
    const label = document.createElement("label");
    label.innerHTML = `Make this as small as possible<select>${Object.entries(S.LP_GOALS).map(([k, v]) => `<option value="${k}"${k === fleet.goal ? " selected" : ""}>${v}</option>`).join("")}</select>`;
    label.querySelector("select").addEventListener("change", (e) => { fleet.goal = e.target.value; solveLp(true); });
    box.append(label);
  }
}
function drawLp() {
  const { p, r } = lp, small = which === "small", s = r.steps[step], wide = r.columns.length, one = s.phase === 1, goalRow = one ? s.w : s.z, done = step === r.steps.length - 1;
  document.querySelector(".lpgrid").classList.toggle("one", !small);
  $("graphbox").hidden = !small, $("lp-answer").hidden = small;
  $("lp-formula").innerHTML = `<div class="st"><span>min Z =</span><span>${terms(p.c)}</span>${p.rows.map((q, i) => `<span>${i ? "" : "so that"}</span><span>${terms(q.a)} ${q.sign === ">=" ? "&ge;" : "&le;"} <b>${num(q.b)}</b> <small>${q.name.toLowerCase()}</small></span>`).join("")}<span></span><span>${small ? "x<sub>1</sub>, x<sub>2</sub>" : "x<sub>1</sub> to x<sub>9</sub>"} &ge; 0 <small>${small ? "trips with a big truck, trips with a small truck" : "trips"}</small></span></div>`;
  // The tableau
  const show = r.columns.map((k, j) => j).filter((j) => one || r.columns[j].kind !== "artificial");
  $("tableau").innerHTML = `<caption class="skip">Tableau ${step}</caption><thead><tr><th>In the plan</th>${show.map((j) => `<th class="${j === s.enter ? "in" : ""}">${sub(r.columns[j].name)}</th>`).join("")}<th>Right side</th><th>Ratio</th></tr></thead><tbody>${s.table.map((t, i) =>
    `<tr>${`<th class="${i === s.leave ? "out" : ""}">${sub(r.columns[s.basis[i]].name)}</th>`}${[...show, wide].map((j) => `<td class="${i === s.leave && j === s.enter ? "pivot" : j === s.enter ? "in" : i === s.leave ? "out" : ""} ${Math.abs(t[j]) < 1e-9 ? "none" : ""}">${num(t[j])}</td>`).join("")}<td>${s.ratios[i] !== undefined && s.ratios[i] < Infinity ? num(s.ratios[i]) : ""}</td></tr>`).join("")}
    ${one ? `<tr><th class="goal">W</th>${[...show, wide].map((j) => `<td class="goal ${j === s.enter ? "in" : ""}">${num(s.w[j])}</td>`).join("")}<td class="goal"></td></tr>` : ""}<tr><th class="${one ? "" : "goal"}">Z</th>${[...show, wide].map((j) => `<td class="${one ? "" : "goal"} ${j === s.enter && !one ? "in" : ""}">${num(s.z[j])}</td>`).join("")}<td class="${one ? "" : "goal"}"></td></tr></tbody>`;
  const name = (j) => sub(r.columns[j].name), says = { x: "", slack: ", which is room to spare", surplus: ", which is more than was asked", artificial: ", which only helps to get started" };
  $("step-says").innerHTML = s.enter < 0 ? r.status === "impossible" ? "<b>No plan is possible.</b> W can't get down to 0, so not all the tons can go out within these limits. Move a slider." : `<b>This is the best plan, and that is certain.</b> Nothing in the bottom row is below zero, so no change makes Z smaller. Z = ${num(r.z)}.`
    : `<b>Phase ${s.phase}.</b> ${one ? "First find any plan that is allowed: get W down to 0." : "The plan is allowed. Now make Z smaller."} ${name(s.enter)} comes in${says[r.columns[s.enter].kind]}, because ${num(goalRow[s.enter])} is the lowest number in row ${one ? "W" : "Z"}. ${s.leave < 0 ? "Nothing stops it, so Z would go down without end." : `Row ${name(s.basis[s.leave])} goes out: its right side divided by the orange number gives the smallest ratio, so that limit is reached first.`}`;
  $("step-count").textContent = `Tableau ${step} of ${r.steps.length - 1}`;
  $("prev").disabled = !step, $("next").disabled = done;
  $("lp-prices").innerHTML = r.status !== "best" ? "" : `<h3 style="margin-top:26px">What one more of each limit is worth</h3><div class="scroll"><table class="plain"><thead><tr><th>Constraint</th><th class="n">Limit</th><th class="n">Used</th><th class="n">Shadow price</th><th>In words</th></tr></thead><tbody>${p.rows.map((q, i) => {
    const used = q.a.reduce((a, v, j) => a + v * r.x[j], 0), y = r.prices[i], [lo, hi] = r.rowRanges[i];
    return `<tr><td>${q.name}</td><td class="n">${num(q.b)}</td><td class="n">${num(used)}</td><td class="n">${num(y)}</td><td>${Math.abs(y) < 1e-7 ? "There is enough of this. More of it changes nothing." : `One more makes Z ${num(Math.abs(y))} ${y > 0 ? "higher" : "lower"}. True between ${num(Math.max(0, lo))} and ${hi === Infinity ? "any amount" : num(hi)}.`}</td></tr>`; }).join("")}</tbody></table></div>`;
  if (small) drawGraph(); else fleetAnswer();
}
function fleetAnswer() {
  const { p, r } = lp, w = r.status === "best" ? S.whole(p) : null;
  if (r.status !== "best") { $("lp-answer").innerHTML = '<p class="big">Not possible with these limits. Fewer tons, more big trucks or more loading positions will do it.</p>'; return; }
  $("lp-answer").innerHTML = `<h3>The best value for each unknown</h3><p>Z = <b>${num(r.z)}</b> when parts of a trip are allowed${w ? `, and <b>${num(w.z)}</b> with whole trips only. Real trips are whole, and that is what makes it so much harder.` : ". With whole trips only it doesn't fit."}</p><div class="scroll"><table class="plain"><thead><tr><th></th><th>Truck and area</th><th class="n">Coefficient c</th><th class="n">Best x</th><th class="n">Whole trips</th><th>The same plan stays best while c is</th></tr></thead><tbody>${p.c.map((c, j) => {
    const [lo, hi] = r.costRanges[j];
    return `<tr><td class="eq">x<sub>${j + 1}</sub></td><td>${p.label[j]}</td><td class="n">${num(c)}</td><td class="n"><b>${num(r.x[j])}</b></td><td class="n">${w ? w.x[j] : ""}</td><td>${hi === Infinity ? `${num(lo)} or more` : `between ${num(lo)} and ${num(hi)}`}</td></tr>`; }).join("")}</tbody></table></div>`;
}
function cut(shape, a, b, c) { // keeps the part of a shape where a.x + b.y <= c
  const out = [], inside = ([x, y]) => a * x + b * y <= c + 1e-9;
  shape.forEach((p, i) => {
    const q = shape[(i + 1) % shape.length];
    if (inside(p)) out.push(p);
    if (inside(p) !== inside(q)) { const [d, e] = [a * p[0] + b * p[1] - c, a * q[0] + b * q[1] - c], t = d / (d - e); out.push([mix(p[0], q[0], t), mix(p[1], q[1], t)]); }
  });
  return out;
}
function drawGraph() {
  const { p, r } = lp, W = 5.6, H = 9.6, svg = $("graph"), at = frame(svg, { w: 560, h: 430, x: [0, W], y: [0, H], left: 42, topp: 26, xs: [0, 1, 2, 3, 4, 5], ys: [0, 2, 4, 6, 8], xText: String, yText: String, xName: "x1, trips with a big truck", yName: "x2, trips with a small truck" });
  let shape = [[0, 0], [W, 0], [W, H], [0, H]];
  for (const q of p.rows) { const m = q.sign === ">=" ? -1 : 1; shape = shape.length ? cut(shape, m * q.a[0], m * q.a[1], m * q.b) : []; }
  const P = ([x, y]) => `${at.X(x).toFixed(1)} ${at.Y(y).toFixed(1)}`, across = (a, b, c) => { // where a line leaves the drawing
    const hits = [];
    if (Math.abs(b) > 1e-9) for (const x of [0, W]) hits.push([x, (c - a * x) / b]);
    if (Math.abs(a) > 1e-9) for (const y of [0, H]) hits.push([(c - b * y) / a, y]);
    return hits.filter(([x, y]) => x >= -1e-6 && x <= W + 1e-6 && y >= -1e-6 && y <= H + 1e-6).sort((u, v) => u[0] - v[0] || v[1] - u[1]);
  };
  if (shape.length) svg.append(el("path", { d: `M${shape.map(P).join("L")}Z`, fill: "#fef0e1" }));
  const label = (x, y, text, anchor = "start", cls = "") => el("text", { x, y, "text-anchor": anchor, class: cls, style: "paint-order:stroke;stroke:#fff;stroke-width:5px" }, text), tags = ["enough tons", "loading hours", "big trucks", "small trucks"];
  p.rows.forEach((q, i) => {
    const e = across(q.a[0], q.a[1], q.b);
    if (e.length < 2) return;
    const [u, v] = [e[0], e[e.length - 1]];
    svg.append(el("line", { x1: at.X(u[0]), y1: at.Y(u[1]), x2: at.X(v[0]), y2: at.Y(v[1]), stroke: "#77787b", "stroke-width": 2 }));
    const spot = i === 0 ? [mix(u[0], v[0], 0.12), mix(u[1], v[1], 0.12)] : i === 1 ? [mix(u[0], v[0], 0.74), mix(u[1], v[1], 0.74)] : i === 2 ? [q.b, H * 0.95] : [W * 0.99, q.b];
    svg.append(label(at.X(spot[0]) + (i === 3 ? 0 : 8), at.Y(spot[1]) - 6, tags[i], i === 3 ? "end" : "start"));
  });
  const place = (s) => [0, 1].map((j) => { const i = s.basis.indexOf(j); return i < 0 ? 0 : s.table[i][r.columns.length]; }), walk = r.steps.slice(0, step + 1).map(place), here = walk[walk.length - 1];
  const z = p.c[0] * here[0] + p.c[1] * here[1], iso = across(p.c[0], p.c[1], z);
  if (iso.length > 1) svg.append(el("line", { x1: at.X(iso[0][0]), y1: at.Y(iso[0][1]), x2: at.X(iso[iso.length - 1][0]), y2: at.Y(iso[iso.length - 1][1]), stroke: "#d9720f", "stroke-width": 2, "stroke-dasharray": "7 5" }));
  svg.append(el("path", { d: `M${walk.map(P).join("L")}`, fill: "none", stroke: "#26272a", "stroke-width": 3, "stroke-linejoin": "round" }));
  for (const c of shape) svg.append(el("circle", { cx: at.X(c[0]), cy: at.Y(c[1]), r: 4.5, fill: "#fff", stroke: "#26272a", "stroke-width": 1.6 }));
  walk.forEach((c, i) => svg.append(el("circle", { cx: at.X(c[0]), cy: at.Y(c[1]), r: i === walk.length - 1 ? 8 : 5, fill: i === walk.length - 1 ? "#f8983c" : "#26272a", stroke: "#26272a", "stroke-width": 2 })));
  const right = at.X(here[0]) > 380;
  svg.append(label(at.X(here[0]) + (right ? -14 : 14), at.Y(here[1]) - 12, `(${num(here[0])}, ${num(here[1])})  Z = ${num(z)}`, right ? "end" : "start", "ink"));
  if (!shape.length) svg.append(label(300, 60, "Nothing is allowed by all four at once", "middle", "ink"));
}
$("next").addEventListener("click", () => { step++; drawLp(); });
$("prev").addEventListener("click", () => { step--; drawLp(); });
for (const t of ["small", "fleet"]) $("tab-" + t).addEventListener("click", () => {
  which = t;
  for (const u of ["small", "fleet"]) $("tab-" + u).setAttribute("aria-selected", u === t);
  $("lp").setAttribute("aria-labelledby", "tab-" + t);
  sliders();
  solveLp();
});

/* ---------- Paper and road ---------- */
const luck = { ...E.NORMAL_DAYS };
for (const [key, name] of [["traffic", "Traffic"], ["rain", "Chance of rain"], ["holes", "Potholes and gravel"], ["delays", "Customers who aren't ready, breakdowns"]])
  slider($("road-sliders"), { name, min: 0, max: 100, step: 5, value: luck[key], text: (v) => key === "rain" ? v + "%" : v < 10 ? "hardly any" : v < 30 ? "a little" : v < 55 ? "normal" : v < 80 ? "a lot" : "terrible", change: (v) => { luck[key] = v; roadDays(); } });
function roadDays() {
  const { plan } = now, r = E.sample(plan, luck, 400), latest = plan.day.back, wide = 15, low = Math.floor((Math.min(plan.m.early, ...r.backs) - 15) / 30) * 30, high = Math.max(latest + 30, Math.ceil(Math.min(Math.max(...r.backs), latest + 360) / 30) * 30), bins = Array(Math.ceil((high - low) / wide)).fill(0);
  for (const b of r.backs) bins[Math.min(bins.length - 1, Math.floor((b - low) / wide))]++;
  const top = Math.max(...bins), svg = $("hist"), hours = []; // whole hours that fit
  for (let v = Math.ceil(low / 60) * 60; v <= high; v += high - low > 480 ? 120 : 60) hours.push(v);
  const at = frame(svg, { w: 640, h: 340, x: [low, high], y: [0, top * 1.22], left: 46, topp: 26, xs: hours, xText: clockOf, yText: whole, yName: "Days", ys: ticks(0, top, 4) });
  bins.forEach((n, i) => {
    if (!n) return;
    const x = at.X(low + i * wide), bar = el("rect", { x: x + 1, y: at.Y(n), width: Math.max(1, at.X(low + wide) - at.X(low) - 2), height: at.Y(0) - at.Y(n), rx: 2, fill: "#d9720f" });
    tell(bar, `${n} of 400 days\nlast truck back between ${clockOf(low + i * wide)} and ${clockOf(low + (i + 1) * wide)}`);
    svg.append(bar);
  });
  const mark = (v, text, y, dash) => { const X = at.X(v), end = X > 420; svg.append(el("line", { x1: X, x2: X, y1: y, y2: at.Y(0), stroke: "#26272a", "stroke-width": 2, "stroke-dasharray": dash }), el("text", { x: X + (end ? -7 : 7), y: y + 11, "text-anchor": end ? "end" : "start", class: "ink", style: "paint-order:stroke;stroke:#fff;stroke-width:4px" }, text)); };
  mark(plan.m.early, `On paper ${clockOf(plan.m.early)}`, 24, null);
  mark(latest, `Has to be back ${clockOf(latest)}`, 48, "5 5");
  const usual = [...r.backs].sort((a, b) => a - b)[200] - plan.m.early;
  $("road-says").textContent = `${(r.onTime * 100).toFixed(1)}% of the orders arrive on time, and on ${Math.round(r.perfect * 100)} of 100 days every one of them does. The last truck is usually ${lasts(Math.abs(usual))} ${usual >= 0 ? "later" : "earlier"} than on paper.`;
}
$("surer").addEventListener("click", () => sameDay() ? open(alone.sure) : (now.weights = E.only("sure"), faders(), improve()));

/* ---------- Start ---------- */
const spy = new IntersectionObserver((all) => all.forEach((e) => { if (e.isIntersecting) document.querySelectorAll(".top nav a").forEach((a) => a.classList.toggle("here", a.hash === "#" + e.target.id)); }), { rootMargin: "-40% 0px -55% 0px" });
document.querySelectorAll("section[id]").forEach((s) => spy.observe(s));
playIcon();
if (calm) minute = 660;
faders();
drawHeat();
sliders();
solveLp();
open(balanced);
requestAnimationFrame(run);
