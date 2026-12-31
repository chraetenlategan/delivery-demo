// The two-phase primal simplex method, keeping every tableau so that it can be read step by step.
"use strict";
(() => { // keeps its names to itself

const TINY = 1e-9;

// Smallest (or largest) of c.x with rows {a, sign: "<=" | ">=" | "=", b} and x >= 0.
// Returns {status, x, z, steps, prices, reduced, ranges}. A step is a whole tableau with what enters and leaves next.
function simplex({ c, rows, names, max = false }) {
  const n = c.length, m = rows.length, cost = c.map((v) => (max ? -v : v));
  rows = rows.map((r) => r.b < 0 ? { ...r, a: r.a.map((v) => -v), b: -r.b, sign: { "<=": ">=", ">=": "<=", "=": "=" }[r.sign], turned: true } : r);
  const columns = (names || c.map((_, j) => `x${j + 1}`)).map((name) => ({ name, kind: "x" })), basis = Array(m), own = Array(m);
  rows.forEach((r, i) => {
    if (r.sign === "=") return;
    own[i] = columns.length;
    columns.push({ name: `${r.sign === "<=" ? "s" : "e"}${i + 1}`, kind: r.sign === "<=" ? "slack" : "surplus", row: i });
    if (r.sign === "<=") basis[i] = own[i];
  });
  rows.forEach((r, i) => { if (basis[i] === undefined) { basis[i] = columns.length; columns.push({ name: `a${i + 1}`, kind: "artificial", row: i }); } });
  const wide = columns.length;
  const table = rows.map((r, i) => [...columns.map((k, j) => j < n ? r.a[j] : k.row === i ? (k.kind === "surplus" ? -1 : 1) : 0), r.b]);
  const w = Array(wide + 1).fill(0), z = [...cost, ...Array(wide - n + 1).fill(0)];
  columns.forEach((k, j) => { if (k.kind === "artificial") w[j] = 1; });
  const take = (row, from, times) => { if (times) for (let j = 0; j <= wide; j++) { row[j] -= times * from[j]; if (Math.abs(row[j]) < TINY) row[j] = 0; } };
  basis.forEach((b, i) => { if (columns[b].kind === "artificial") take(w, table[i], 1); });

  const steps = [], two = columns.some((k) => k.kind === "artificial");
  let phase = two ? 1 : 2, status = "";
  for (let turn = 0; turn < 200 && !status; turn++) {
    if (phase === 1 && -w[wide] < 1e-7) phase = 2;
    const goal = phase === 1 ? w : z, may = (j) => phase === 1 || columns[j].kind !== "artificial";
    let enter = -1; // the most negative one; after many turns the first one, which can't go round in circles
    for (let j = 0; j < wide; j++) if (may(j) && goal[j] < -1e-8 && (enter < 0 || turn < 60 && goal[j] < goal[enter] - TINY)) enter = j;
    const step = { phase, basis: [...basis], table: table.map((r) => [...r]), w: [...w], z: [...z], enter, leave: -1, ratios: [] };
    steps.push(step);
    if (enter < 0) { status = phase === 1 ? "impossible" : "best"; break; }
    step.ratios = table.map((r) => (r[enter] > 1e-8 ? r[wide] / r[enter] : Infinity));
    // In phase 2 an artificial variable that stayed behind at 0 has to go first, so that it never grows again.
    const stuck = phase === 2 ? basis.findIndex((b, i) => columns[b].kind === "artificial" && Math.abs(table[i][enter]) > 1e-8) : -1;
    let leave = stuck;
    if (leave < 0) step.ratios.forEach((q, i) => { if (q < Infinity && (leave < 0 || q < step.ratios[leave] - TINY || Math.abs(q - step.ratios[leave]) <= TINY && basis[i] < basis[leave])) leave = i; });
    if (leave < 0) { status = "endless"; break; }
    step.leave = leave;
    const by = table[leave][enter];
    for (let j = 0; j <= wide; j++) table[leave][j] /= by;
    table.forEach((r, i) => { if (i !== leave) take(r, table[leave], r[enter]); });
    take(w, table[leave], w[enter]);
    take(z, table[leave], z[enter]);
    basis[leave] = enter;
  }
  const x = Array(n).fill(0);
  basis.forEach((b, i) => { if (b < n) x[b] = table[i][wide]; });
  const result = { status, steps, columns, x, z: c.reduce((a, v, j) => a + v * x[j], 0) };
  if (status !== "best") return result;
  const sign = max ? -1 : 1;
  // What Z changes by when a right-hand side grows by one, and how far that stays true.
  result.prices = rows.map((r, i) => own[i] === undefined ? null : sign * (r.turned ? -1 : 1) * (r.sign === "<=" ? -z[own[i]] : z[own[i]]));
  result.rowRanges = rows.map((r, i) => {
    if (own[i] === undefined) return null;
    let down = Infinity, up = Infinity;
    table.forEach((t) => {
      const d = t[own[i]] * (r.sign === "<=" ? 1 : -1);
      if (d > 1e-9) down = Math.min(down, t[wide] / d);
      if (d < -1e-9) up = Math.min(up, t[wide] / -d);
    });
    return r.turned ? [-r.b - up, -r.b + down] : [r.b - down, r.b + up];
  });
  // Between which values a coefficient of the objective can move before another plan is best.
  result.costRanges = c.map((v, j) => {
    const at = basis.indexOf(j);
    let down = Infinity, up = Infinity;
    if (at < 0) down = z[j];
    else for (let k = 0; k < wide; k++) {
      if (k === j || basis.includes(k) || columns[k].kind === "artificial") continue;
      const t = table[at][k];
      if (t > 1e-9) up = Math.min(up, z[k] / t);
      if (t < -1e-9) down = Math.min(down, z[k] / -t);
    }
    return max ? [v - up, v + down] : [v - down, v + up];
  });
  result.reduced = z.slice(0, n).map((v) => sign * v);
  return result;
}

// Only whole trips: branch and bound. Solve without that demand, split on a broken number, and drop what can't get better.
function whole(problem) {
  const n = problem.c.length, better = (a, b) => (problem.max ? a > b + 1e-7 : a < b - 1e-7);
  let best = null, looked = 0;
  const todo = [[]];
  while (todo.length && looked < 3000) {
    const extra = todo.pop(), r = simplex({ ...problem, rows: [...problem.rows, ...extra] });
    looked++;
    if (r.status !== "best" || best && !better(r.z, best.z)) continue;
    const j = r.x.findIndex((v) => Math.abs(v - Math.round(v)) > 1e-6);
    if (j < 0) { best = { x: r.x.map(Math.round), z: r.z }; continue; }
    const row = Array.from({ length: n }, (_, k) => +(k === j)), low = Math.floor(r.x[j]);
    todo.push([...extra, { a: row, sign: "<=", b: low }], [...extra, { a: row, sign: ">=", b: low + 1 }]);
  }
  return best && { ...best, looked };
}

// The same day as a small linear program: how many trips each size of truck makes to each area.
const FLEET = {
  areas: [{ name: "In town", km: 45, kmh: 32, tons: 24 }, { name: "Next towns", km: 130, kmh: 55, tons: 18 }, { name: "Far away", km: 250, kmh: 64, tons: 10 }],
  trucks: [{ name: "Big", tons: 8, tare: 6.4, there: 2, trip: 1300 }, { name: "Middle", tons: 5, tare: 4, there: 3, trip: 520 }, { name: "Small", tons: 2.5, tare: 2.1, there: 4, trip: 90 }],
  day: 8.5, docks: 3, window: 1.1, diesel: 23, wage: 115, wear: 3.4, unload: 0.24,
};
const LP_GOALS = { money: "Rand", fuel: "Litres of diesel", km: "Kilometres", hours: "Hours of work", trips: "Trips" };
function fleetProblem(f = FLEET, goal = "money") {
  const c = [], hours = [], names = [], cells = [];
  for (const t of f.trucks) for (const a of f.areas) {
    const load = Math.min(60, Math.max(15, 5 * Math.round((15 + t.tons * 1.25) / 5))) / 60, long = load + a.km / a.kmh + t.tons * f.unload;
    const fuel = a.km * (0.12 + 0.009 * (t.tare + t.tons / 2)), money = fuel * f.diesel + a.km * f.wear + long * f.wage + t.trip;
    const cell = { truck: t, area: a, load, hours: long, fuel, money, km: a.km, trips: 1 };
    cells.push(cell);
    hours.push(long);
    c.push(cell[goal]);
    names.push(`${t.name} · ${a.name}`);
  }
  const at = (i, j) => i * f.areas.length + j, blank = () => Array(c.length).fill(0);
  const rows = f.areas.map((a, j) => { const r = blank(); f.trucks.forEach((t, i) => { r[at(i, j)] = t.tons; }); return { a: r, sign: ">=", b: a.tons, name: `Tons for ${a.name.toLowerCase()}`, unit: "tons" }; });
  f.trucks.forEach((t, i) => { const r = blank(); f.areas.forEach((_, j) => { r[at(i, j)] = hours[at(i, j)]; }); rows.push({ a: r, sign: "<=", b: t.there * f.day, name: `Hours of the ${t.name.toLowerCase()} trucks`, unit: "hours" }); });
  rows.push({ a: cells.map((k) => k.load), sign: "<=", b: f.docks * f.window, name: "Hours at the loading positions", unit: "hours" });
  return { c, rows, names, cells };
}

const simplexApi = { simplex, whole, fleetProblem, FLEET, LP_GOALS };
if (typeof module !== "undefined") module.exports = simplexApi; else self.Simplex = simplexApi;
})();
