// Small things that every drawing on the page uses.
"use strict";
const $ = (id) => document.getElementById(id);
const el = (name, attrs = {}, inside = []) => {
  const e = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v);
  for (const x of [].concat(inside)) e.append(x);
  return e;
};
const clear = (e) => { e.replaceChildren(); return e; };
const NARROW = "\u202f";
const whole = (v) => Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, NARROW);
const clockOf = (min) => { const m = Math.round(min); return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const lasts = (min) => { const m = Math.round(min); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`; };
const show = {
  money: (v) => `R${NARROW}${whole(v)}`, fuel: (v) => `${whole(v)} litres`, km: (v) => `${whole(v)} km`, early: clockOf, trucks: (v) => `${whole(v)} trucks`,
  sure: (v) => `${v >= 99.95 ? 100 : v.toFixed(1)}%`, roads: (v) => `${whole(v)} km`, fair: lasts,
};
const apart = { ...show, early: lasts, sure: (v) => `${v.toFixed(1)} points`, trucks: (v) => `${whole(v)} ${Math.round(v) === 1 ? "truck" : "trucks"}` };

// Round numbers for an axis.
function ticks(low, high, about = 5) {
  const rough = (high - low) / about, ten = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 2.5, 5, 10].map((x) => x * ten).find((x) => x >= rough), out = [];
  for (let v = Math.ceil(low / step - 1e-9) * step; v <= high + step * 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

const tip = $("tip");
function tell(target, text) { // a tooltip for the mouse and for the keyboard
  const at = (x, y) => {
    clear(tip);
    const [first, ...rest] = (typeof text === "function" ? text() : text).split("\n"), b = document.createElement("b");
    b.textContent = first;
    tip.append(b, rest.join(" · "));
    tip.hidden = false;
    const box = tip.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(innerWidth - box.width - 8, x + 14)) + "px";
    tip.style.top = (y + 18 + box.height > innerHeight ? y - box.height - 12 : y + 18) + "px";
  };
  target.addEventListener("pointermove", (e) => at(e.clientX, e.clientY));
  target.addEventListener("pointerleave", () => { tip.hidden = true; });
  target.addEventListener("focus", () => { const r = target.getBoundingClientRect(); if (target.matches(":focus-visible")) at(r.x + r.width / 2, r.y + r.height / 2); });
  target.addEventListener("blur", () => { tip.hidden = true; });
}
function press(target, name, act) { // makes a piece of a drawing work as a button
  target.setAttribute("tabindex", "0");
  target.setAttribute("role", "button");
  target.setAttribute("aria-label", name);
  target.addEventListener("click", act);
  target.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act(e); } });
}

// A frame with two axes. Returns how to go from a value to a place.
function frame(svg, { w, h, x: [x0, x1], y: [y0, y1], left = 74, bottom = 48, topp = 14, right = 16, xs, ys, xText, yText, xName, yName }) {
  clear(svg);
  const X = (v) => left + (v - x0) / (x1 - x0) * (w - left - right), Y = (v) => h - bottom - (v - y0) / (y1 - y0) * (h - topp - bottom);
  for (const v of ys || ticks(y0, y1)) svg.append(el("line", { x1: left, x2: w - right, y1: Y(v), y2: Y(v), class: "axis" }), el("text", { x: left - 8, y: Y(v) + 4, "text-anchor": "end" }, yText(v)));
  for (const v of xs || ticks(x0, x1)) svg.append(el("text", { x: X(v), y: h - bottom + 20, "text-anchor": "middle" }, xText(v)));
  svg.append(el("line", { x1: left, x2: w - right, y1: h - bottom, y2: h - bottom, stroke: "#98999d" }));
  if (xName) svg.append(el("text", { x: w - right, y: h - 6, "text-anchor": "end", class: "ink" }, xName));
  if (yName) svg.append(el("text", { x: 2, y: 12, class: "ink" }, yName));
  return { X, Y };
}

function slider(box, { name, min, max, step, value, text, change }) {
  const label = document.createElement("label"), out = document.createElement("output"), input = document.createElement("input");
  Object.assign(input, { type: "range", min, max, step });
  input.value = value;
  out.textContent = text(value);
  input.setAttribute("aria-valuetext", text(value));
  input.addEventListener("input", () => { out.textContent = text(+input.value); input.setAttribute("aria-valuetext", text(+input.value)); change(+input.value); });
  label.append(name, out, input);
  box.append(label);
  return { input, put(v) { input.value = v; out.textContent = text(v); } };
}
