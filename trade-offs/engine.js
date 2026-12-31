// The made-up day and the planner behind the trade-offs. Runs in a web worker, in the page and in Node.js (the tests).
//
// A plan is a list of trips for each truck. solve() ruins and recreates it, the same idea as in the real planner, but it
// weighs eight goals at once: Z = sum of weight x (measure / normal measure), plus a lot for every order left behind.
"use strict";
(() => { // keeps its names to itself

const UNIT_KM = 0.16; // one step on the map
const ROADS = { // km/h on paper, how much longer it really takes, and whether it is hard on a truck
  highway: { name: "Highway", kmh: 76, real: 1.04, rough: 0 },
  main: { name: "Main road", kmh: 60, real: 1.08, rough: 0 },
  holes: { name: "Tar with potholes", kmh: 58, real: 1.55, rough: 1 },
  gravel: { name: "Gravel", kmh: 48, real: 1.4, rough: 1 },
};
const STREET_KMH = 26;
const TOWNS = [ // name, x, y, shops
  ["Depot", 455, 335, 5], ["Goudrif", 565, 300, 6], ["Oosterpoort", 735, 285, 6], ["Noordveld", 665, 120, 5], ["Rooikop", 215, 75, 5],
  ["Vaalbrug", 745, 540, 5], ["Mielierand", 245, 490, 4], ["Klipdam", 75, 585, 3], ["Doringpan", 320, 235, 3], ["Witkrans", 95, 290, 3],
  ["", 385, 425, 0], ["", 445, 170, 0], ["", 430, 590, 0],
];
const LINKS = [ // from, to, kind, bend of the drawn line
  [0, 1, "main", 6], [1, 2, "highway", -8], [2, 3, "highway", 22], [1, 3, "main", -14], [2, 5, "highway", -26], [0, 5, "holes", 18],
  [0, 10, "highway", 6], [10, 6, "highway", -8], [6, 7, "highway", 14], [0, 8, "gravel", -8], [8, 4, "gravel", 14], [0, 11, "main", 10], [11, 4, "main", 24],
  [8, 9, "holes", -14], [6, 9, "main", 18], [9, 4, "main", -30], [11, 3, "main", -12], [9, 7, "gravel", 22], [10, 12, "main", -10], [12, 5, "main", 22], [7, 12, "main", 18],
];
const NAMES = ["Tavern", "Bottle Store", "Liquors", "Pub", "Liquor Store", "Bar", "Wholesale"];
const GOALS = [
  { key: "money", name: "Spend less", unit: "R", better: "less", out: "Cost of the day" },
  { key: "fuel", name: "Burn less diesel", unit: "litres", better: "less", out: "Diesel" },
  { key: "km", name: "Drive fewer kilometres", unit: "km", better: "less", out: "Distance" },
  { key: "early", name: "Finish the day early", unit: "time", better: "less", out: "Last truck back" },
  { key: "trucks", name: "Send fewer, fuller trucks", unit: "trucks", better: "less", out: "Trucks sent" },
  { key: "sure", name: "Be sure to arrive on time", unit: "%", better: "more", out: "Delivered on time" },
  { key: "roads", name: "Stay on good roads", unit: "km", better: "less", out: "On bad roads" },
  { key: "fair", name: "Share the work fairly", unit: "min", better: "less", out: "Longest against shortest day" },
];
const DAY = { big: 4, middle: 4, small: 3, docks: 3, opens: 480, deliverBy: 960, back: 1050, maxKm: 0, busy: 100, diesel: 23, wage: 115, truck: 950, wear: 3.4 };
const SIZES = { big: { kg: 8000, tare: 6400 }, middle: { kg: 5000, tare: 4000 }, small: { kg: 2500, tare: 2100 } };
const BALANCED = { money: 5, fuel: 3, km: 3, early: 4, trucks: 3, sure: 5, roads: 4, fair: 2 };
// Every goal is put on the same scale: 0 is the best that is possible for it, 1 is what it becomes when nobody cares.
const IDEAL = { money: 19000, fuel: 195, km: 1000, early: 800, trucks: 6, sure: 0, roads: 58, fair: 5 };
const SPREAD = { money: 10000, fuel: 100, km: 700, early: 170, trucks: 5, sure: 3, roads: 270, fair: 110 };
const LEFT_BEHIND = 6;

function dice(seed) { // mulberry32
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const bell = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185 * r());

function makeStops(busy = 100) {
  const r = dice(2026), stops = [];
  TOWNS.forEach(([town, x, y, count], node) => {
    for (let i = 0; i < count; i++) {
      const turn = r() * 6.283, far = 9 + r() * 17, size = r();
      const kg = Math.round((size < 0.5 ? 90 + r() * 500 : size < 0.88 ? 600 + r() * 1300 : 2000 + r() * 1100) * busy / 1000) * 10;
      stops.push({ id: stops.length + 1, name: `${town === "Depot" ? "Depot Road" : town} ${NAMES[Math.floor(r() * 7)]}`, node, x: x + Math.cos(turn) * far, y: y + Math.sin(turn) * far,
        kg, closes: r() < 0.16 ? 720 : 0, rating: "AABBBCD"[Math.floor(r() * 7)] });
    }
  });
  return stops;
}
const unloadMinutes = (kg) => kg <= 100 ? 15 : 15 + 75 * (kg - 100) / 6900;
const loadMinutes = (kg) => Math.min(60, Math.max(15, 5 * Math.round((15 + kg / 800) / 5)));
const litresPerKm = (kg) => 0.12 + 0.009 * kg / 1000;

const EDGES = LINKS.map(([a, b, kind, bend], id) => {
  const [x1, y1, x2, y2] = [TOWNS[a][1], TOWNS[a][2], TOWNS[b][1], TOWNS[b][2]], long = Math.hypot(x2 - x1, y2 - y1);
  const cx = (x1 + x2) / 2 - (y2 - y1) / long * bend * 2, cy = (y1 + y2) / 2 + (x2 - x1) / long * bend * 2;
  let km = 0, before = [x1, y1];
  for (let k = 1; k <= 20; k++) {
    const p = curve([x1, y1], [cx, cy], [x2, y2], k / 20);
    km += Math.hypot(p[0] - before[0], p[1] - before[1]) * UNIT_KM;
    before = p;
  }
  km *= 1.08;
  return { id, a, b, kind, km, paper: km / ROADS[kind].kmh * 60, rough: ROADS[kind].rough * km, from: [x1, y1], bend: [cx, cy], to: [x2, y2] };
});
function curve(p, c, q, t) {
  const u = 1 - t;
  return [u * u * p[0] + 2 * u * t * c[0] + t * t * q[0], u * u * p[1] + 2 * u * t * c[1] + t * t * q[1]];
}

// The way between every two towns, best for these weights: a kilometre, a minute and a kilometre of bad road each have a price.
function ways(weights, day, closed = []) {
  const w = weights, n = TOWNS.length;
  const perKm = w.km / SPREAD.km + w.fuel * 0.19 / SPREAD.fuel + w.money * (day.wear + 0.19 * day.diesel) / SPREAD.money + 1e-6;
  const perMin = w.money * day.wage / 60 / SPREAD.money + w.early / SPREAD.early / 4 + w.sure * 0.002 + w.fair * 0.0002 + 1e-6;
  const perRough = w.roads / SPREAD.roads + w.sure * 0.0006;
  const found = [];
  for (let from = 0; from < n; from++) {
    const cost = Array(n).fill(Infinity), by = Array(n).fill(null), open = new Set(cost.keys());
    cost[from] = 0;
    while (open.size) {
      const at = [...open].reduce((a, b) => cost[b] < cost[a] ? b : a);
      open.delete(at);
      for (const e of EDGES) {
        if (e.a !== at && e.b !== at || closed.includes(e.id)) continue;
        const to = e.a === at ? e.b : e.a, then = cost[at] + perKm * e.km + perMin * e.paper + perRough * e.rough;
        if (then < cost[to]) cost[to] = then, by[to] = { edge: e, before: at };
      }
    }
    found.push(cost.map((_, to) => {
      const way = { km: 0, paper: 0, rough: 0, edges: [] };
      for (let at = to; at !== from && by[at]; at = by[at].before) {
        const { edge } = by[at];
        way.km += edge.km, way.paper += edge.paper, way.rough += edge.rough;
        way.edges.unshift([edge.id, edge.a !== at]);
      }
      return way;
    }));
  }
  return found;
}

// Legs between the depot (0) and every stop.
function legsFor(stops, weights, day, closed) {
  const between = ways(weights, day, closed), depot = { node: 0, x: TOWNS[0][1], y: TOWNS[0][2] }, all = [depot, ...stops];
  const off = all.map((s) => Math.hypot(s.x - TOWNS[s.node][1], s.y - TOWNS[s.node][2]) * UNIT_KM * 1.3);
  return all.map((a, i) => all.map((b, j) => {
    if (i === j) return { km: 0, min: 0, street: 0, rough: 0, edges: [] };
    const street = a.node === b.node ? Math.hypot(a.x - b.x, a.y - b.y) * UNIT_KM * 1.4 : off[i] + off[j];
    const way = between[a.node][b.node];
    return { km: way.km + street, min: way.paper + street / STREET_KMH * 60, street, rough: way.rough, edges: way.edges };
  }));
}

function makeTrucks(day) {
  const trucks = [];
  for (const size of ["big", "middle", "small"]) for (let i = 0; i < day[size]; i++) trucks.push({ name: `${trucks.length + 1}`, size, ...SIZES[size], load: loadMinutes(SIZES[size].kg) });
  return trucks;
}

// What one truck does when it may leave at `leaves`. Null when that breaks a constraint.
function drive(truck, trips, leaves, legs, stops, day) {
  const out = { km: 0, fuel: 0, min: 0, rough: 0, back: 0, risk: 0, trips: 0, unload: 0, times: [] };
  let clock = leaves, first = true;
  for (const trip of trips) {
    if (!trip.length) continue;
    let kg = 0, at = 0;
    for (const s of trip) kg += stops[s - 1].kg;
    if (kg > truck.kg) return null;
    if (!first) clock += Math.max(60, truck.load);
    first = false;
    const said = { load: clock - truck.load, leave: clock, kg, stops: [] };
    for (const s of trip) {
      const leg = legs[at][s], stop = stops[s - 1], long = unloadMinutes(stop.kg);
      clock += leg.min;
      if (stop.closes && clock > stop.closes) return null;
      out.km += leg.km, out.min += leg.min, out.rough += leg.rough, out.fuel += leg.km * litresPerKm(truck.tare + kg);
      said.stops.push({ id: s, arrive: clock, done: clock + long });
      if (stop.closes) out.risk += Math.max(0, clock + 60 - stop.closes) / 60;
      clock += long;
      out.unload += long;
      if (clock > day.deliverBy) return null;
      out.risk += Math.max(0, clock + 90 - day.deliverBy) / 90;
      kg -= stop.kg;
      at = s;
    }
    const home = legs[at][0];
    clock += home.min;
    out.km += home.km, out.min += home.min, out.rough += home.rough, out.fuel += home.km * litresPerKm(truck.tare);
    said.back = clock;
    out.times.push(said);
    out.trips++;
  }
  if (clock > day.back || day.maxKm && out.km > day.maxKm) return null;
  out.back = clock;
  return out;
}

// Who loads when: the longest first trip first, at the position that is free first.
function departures(trucks, plan, legs, stops, day) {
  const long = plan.map((trips) => {
    const trip = trips.find((t) => t.length);
    if (!trip) return 0;
    let at = 0, sum = trips.filter((t) => t.length).length > 1 ? 1000 : 0; // whoever has to come back for a second load goes first
    for (const s of trip) sum += legs[at][s].min + unloadMinutes(stops[s - 1].kg), at = s;
    return sum + legs[at][0].min;
  });
  const free = Array(day.docks).fill(day.opens), leaves = Array(trucks.length).fill(0);
  const line = plan.map((_, t) => t).sort((a, b) => long[b] - long[a]);
  for (const t of line) {
    const at = free.indexOf(Math.min(...free));
    leaves[t] = free[at] + trucks[t].load;
    if (long[t]) free[at] = leaves[t];
  }
  return leaves;
}

function measure(did, day) {
  const used = did.filter((d) => d && d.trips), sum = (key) => used.reduce((a, d) => a + d[key], 0);
  const duty = used.map((d) => d.back - d.times[0].load), hours = duty.reduce((a, b) => a + b, 0) / 60;
  const m = { km: sum("km"), fuel: sum("fuel"), roads: sum("rough"), trucks: used.length, trips: sum("trips"), risk: sum("risk"), hours, unload: sum("unload"),
    early: Math.max(day.opens, ...used.map((d) => d.back)), fair: used.length ? Math.max(...duty) - Math.min(...duty) : 0 };
  m.money = m.fuel * day.diesel + m.km * day.wear + hours * day.wage + m.trucks * day.truck;
  return m;
}

// The parts of the objective function: what each goal adds to Z.
function parts(m, w) {
  const now = { ...m, sure: m.risk, trucks: m.trucks + 0.1 * (m.trips - m.trucks) };
  return Object.fromEntries(GOALS.map(({ key }) => [key, w[key] * (now[key] - IDEAL[key]) / SPREAD[key]]));
}
const total = (p) => Object.values(p).reduce((a, b) => a + b, 0);

function solve({ weights, day = DAY, seed = 1, turns = 5000, closed = [], starts = [], heatUp = 8 }) {
  const stops = makeStops(day.busy), trucks = makeTrucks(day), legs = legsFor(stops, weights, day, closed), r = dice(seed), w = weights;
  const near = legs.map((row) => row.map((_, i) => i).slice(1).sort((a, b) => row[a].km - row[b].km));
  const worth = (s) => LEFT_BEHIND * (1 + (3 - "ABCD".indexOf(stops[s - 1].rating)) * 0.4);

  function judge(plan, left) {
    const leaves = departures(trucks, plan, legs, stops, day), did = [];
    for (let t = 0; t < trucks.length; t++) {
      const d = drive(trucks[t], plan[t], leaves[t], legs, stops, day);
      if (!d) return null;
      did.push(d);
    }
    const m = measure(did, day);
    const z = total(parts(m, w)) + left.reduce((a, s) => a + worth(s), 0);
    // Only the last truck counts for finishing early, but a search needs to feel that the others get earlier too.
    return { plan, left, leaves, did, m, z, felt: z + w.early * did.reduce((a, d) => a + (d.trips ? ((d.back - 480) / 480) ** 6 : 0), 0) * 0.02 };
  }
  // What a truck costs by itself, while looking for a place for a stop.
  function alone(d, latest) {
    if (!d.trips) return 0;
    const duty = d.back - d.times[0].load;
    return w.money * (d.fuel * day.diesel + d.km * day.wear + duty / 60 * day.wage + day.truck) / SPREAD.money + w.fuel * d.fuel / SPREAD.fuel + w.km * d.km / SPREAD.km
      + w.early * (Math.max(0, d.back - latest) + 120 * ((d.back - 480) / 480) ** 4) / SPREAD.early + w.trucks * (0.9 + 0.1 * d.trips) / SPREAD.trucks + w.sure * d.risk / SPREAD.sure
      + w.roads * d.rough / SPREAD.roads + w.fair * (duty / 60) ** 2 * 0.35 / SPREAD.fair;
  }
  function insert(now, todo) {
    const plan = now.plan.map((trips) => trips.map((t) => [...t])), leaves = [...now.leaves], left = [];
    const did = plan.map((trips, t) => drive(trucks[t], trips, leaves[t], legs, stops, day));
    if (did.some((d) => !d)) return null;
    for (const s of todo) {
      let best = null;
      const latest = Math.max(900, ...did.map((d) => d.back));
      const empty = new Set();
      for (let t = 0; t < trucks.length; t++) {
        const trips = plan[t], used = trips.some((x) => x.length);
        if (!used) { if (empty.has(trucks[t].size)) continue; empty.add(trucks[t].size); }
        const was = alone(did[t], latest);
        for (let k = 0; k < 2; k++) {
          if (k && !trips[0].length) continue;
          const kg = trips[k].reduce((a, x) => a + stops[x - 1].kg, 0);
          if (kg + stops[s - 1].kg > trucks[t].kg) continue;
          for (let i = 0; i <= trips[k].length; i++) {
            if (r() < 0.02) continue; // now and then not the best place, to get out of a rut
            trips[k].splice(i, 0, s);
            const d = drive(trucks[t], trips, leaves[t], legs, stops, day);
            trips[k].splice(i, 1);
            if (!d) continue;
            const more = alone(d, latest) - was;
            if (!best || more < best.more) best = { more, t, k, i, d };
          }
        }
      }
      if (!best || best.more > worth(s)) { left.push(s); continue; }
      plan[best.t][best.k].splice(best.i, 0, s);
      did[best.t] = best.d;
    }
    return judge(plan, left);
  }

  const everyone = stops.map((s) => s.id);
  let now = null;
  for (const known of starts) { // plans that were good for something else: the best of them for these weights is a head start
    if (known.length !== trucks.length) continue;
    const there = new Set(known.flat(2)), next = judge(known.map((trips) => trips.map((x) => [...x])), everyone.filter((s) => !there.has(s)));
    if (next && (!now || next.z < now.z)) now = next;
  }
  if (!now) {
    const nothing = judge(trucks.map(() => [[], []]), []);
    nothing.leaves = trucks.map((t, i) => day.opens + t.load * (1 + Math.floor(i / day.docks)));
    now = insert(nothing, [...everyone].sort((a, b) => legs[0][b].km - legs[0][a].km)) || { ...nothing, left: everyone, z: Infinity, felt: Infinity };
  }
  const heavy = Object.values(w).reduce((a, b) => a + b, 0);
  let best = now;
  const trace = [best.z];
  for (let turn = 0; turn < turns; turn++) {
    const out = new Set(now.left), how = r(), many = 2 + Math.floor(r() * r() * 14);
    if (how < 0.18) { // empty a whole truck
      const used = now.plan.map((_, t) => t).filter((t) => now.did[t] && now.did[t].trips);
      if (used.length) now.plan[used[Math.floor(r() * used.length)]].flat().forEach((s) => out.add(s));
    } else if (how < 0.8) { // some that lie together
      const middle = 1 + Math.floor(r() * stops.length);
      for (const s of near[middle].slice(0, many)) out.add(s + 0 || 1);
      out.add(middle);
    } else for (let i = 0; i < many; i++) out.add(1 + Math.floor(r() * stops.length));
    out.delete(0);
    const rest = { plan: now.plan.map((trips) => trips.map((t) => t.filter((s) => !out.has(s)))), leaves: now.leaves };
    for (const trips of rest.plan) if (!trips[0].length && trips[1].length) trips.reverse();
    const todo = [...out], by = r();
    if (by < 0.4) todo.sort((a, b) => stops[b - 1].kg - stops[a - 1].kg);
    else if (by < 0.7) todo.sort((a, b) => legs[0][b].km - legs[0][a].km);
    else todo.sort(() => r() - 0.5);
    const next = insert(rest, todo);
    if (turn % Math.ceil(turns / 80) === 0) trace.push(best.z);
    if (!next) continue;
    const heat = 0.01 * heatUp * heavy * (1 - turn / turns) ** 2;
    if (next.felt < now.felt - heat * Math.log(1 - r()) * 0.3) now = next;
    if (now.z < best.z - 1e-9) best = now;
  }
  return { ...report(best, { weights, day, closed, stops, trucks, legs }), trace: [...trace, best.z], turns };
}

function report(best, { weights, day, closed, stops, trucks, legs }) {
  const plan = { weights, day, closed, plan: best.plan, left: best.left, z: best.z, did: best.did };
  const sure = sample(plan, NORMAL_DAYS, 150, { stops, trucks, legs });
  const carried = best.did.reduce((a, d) => a + (d ? d.times.reduce((x, t) => x + t.kg, 0) : 0), 0);
  const room = best.did.reduce((a, d, t) => a + (d ? d.times.length * trucks[t].kg : 0), 0);
  plan.m = { ...best.m, sure: sure.onTime * 100, full: room ? carried / room * 100 : 0, kg: carried, left: best.left.length };
  return plan;
}

// What the road does to a plan. Each made-up day draws its own traffic, rain, holes and hold-ups.
const NORMAL_DAYS = { traffic: 35, rain: 15, holes: 40, delays: 35 }; // 0 to 100
function sample(plan, road, days, ready) {
  const { day } = plan, stops = ready ? ready.stops : makeStops(day.busy), trucks = ready ? ready.trucks : makeTrucks(day);
  const legs = ready ? ready.legs : legsFor(stops, plan.weights, day, plan.closed), r = dice(77);
  let onTime = 0, count = 0, perfect = 0;
  const backs = [], late = {}, delays = [];
  for (let k = 0; k < days; k++) {
    const wet = r() * 100 < road.rain, jam = Math.exp(bell(r) * 0.16 * road.traffic / 50 + road.traffic / 450);
    let latest = 0, missed = 0;
    plan.did.forEach((d, t) => {
      if (!d || !d.trips) return;
      let clock = d.times[0].leave + Math.abs(bell(r)) * 16 * road.delays / 50;
      d.times.forEach((trip, n) => {
        if (n) clock += Math.max(60, trucks[t].load);
        let at = 0;
        for (const s of [...trip.stops.map((x) => x.id), 0]) {
          const leg = legs[at][s];
          let min = leg.street / STREET_KMH * 60 * jam;
          for (const [id] of leg.edges) {
            const e = EDGES[id], kind = ROADS[e.kind], bad = 1 + (kind.real - 1) * (kind.rough ? road.holes / 50 : 1);
            min += e.paper * bad * (kind.rough ? 1 : jam) * (wet ? (e.kind === "gravel" ? 1.45 : 1.12) : 1);
          }
          if (r() < 0.006 * road.delays / 35) min += 50; // a breakdown or a tyre
          clock += min;
          if (s) {
            const stop = stops[s - 1], done = clock + unloadMinutes(stop.kg) * Math.exp(bell(r) * 0.4 * road.delays / 50);
            const ok = done <= day.deliverBy && (!stop.closes || clock <= stop.closes);
            count++;
            if (ok) onTime++; else missed++, late[s] = (late[s] || 0) + 1;
            clock = done;
          }
          at = s;
        }
      });
      latest = Math.max(latest, clock);
    });
    backs.push(latest);
    delays.push(missed);
    if (!missed) perfect++;
  }
  return { onTime: count ? onTime / count : 1, perfect: perfect / days, backs, late, missed: delays };
}

// One goal pushed to the end, with a little of everything else so that ties go the sensible way.
const only = (key) => Object.fromEntries(GOALS.map((g) => [g.key, g.key === key ? 10 : 0.1]));

const api = { solve, sample, only, makeStops, makeTrucks, legsFor, ways, parts, curve, unloadMinutes, loadMinutes, litresPerKm, dice, GOALS, DAY, SIZES, BALANCED, IDEAL, SPREAD, NORMAL_DAYS, ROADS, TOWNS, EDGES, UNIT_KM };
if (typeof module !== "undefined") module.exports = api; else self.Engine = api;
})();
