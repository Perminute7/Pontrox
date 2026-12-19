// Run from /workspaces/Pontrox/spikes/replicad:   node check-templates.mjs
import opencascade from "./node_modules/replicad-opencascadejs/dist/replicad_single.js";
import * as replicad from "replicad";
import { makeSafe } from "./safe.mjs";
import { TEMPLATES } from "../../app/cad/templates.mjs";

replicad.setOC(await opencascade());
makeSafe();

const GAP = 10;
const BED = [220, 220, 250];

function runCode(code, values) {
  const names = Object.keys(replicad);
  const fn = new Function(...names, "p", `"use strict";\n${code}`);
  const result = fn(...names.map((n) => replicad[n]), values);
  const keys = result && typeof result === "object" ? Object.keys(result) : [];
  if (keys.length < 1) throw new Error("The code must return { partName: shape }");
  return result;
}

// Triangulates a shape: number of separate pieces plus bounding box
function analyze(shape) {
  const m = shape.mesh({ tolerance: 0.1, angularTolerance: 0.3 });
  const v = m.vertices;
  const t = m.triangles;
  const ids = new Map();
  const parent = [];
  const pos = [];
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const q = (x) => (Math.round(x * 1000) / 1000 + 0).toFixed(3);
  const idOf = (i) => {
    const x = v[3 * i], y = v[3 * i + 1], z = v[3 * i + 2];
    const k = `${q(x)},${q(y)},${q(z)}`;
    let id = ids.get(k);
    if (id === undefined) {
      id = parent.length;
      ids.set(k, id);
      parent.push(id);
      pos.push([x, y, z]);
    }
    return id;
  };
  for (let i = 0; i < t.length; i += 3) {
    const a = idOf(t[i]), b = idOf(t[i + 1]), c = idOf(t[i + 2]);
    parent[find(a)] = find(b);
    parent[find(b)] = find(c);
  }
  const roots = new Set(pos.map((_, id) => find(id)));
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const p of pos) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], p[k]);
      max[k] = Math.max(max[k], p[k]);
    }
  }
  return { pieces: roots.size, size: max.map((x, k) => x - min[k]) };
}

function checkParts(info) {
  for (const [name, a] of Object.entries(info)) {
    if (a.pieces !== 1) return `Part "${name}" builds as ${a.pieces} separate pieces.`;
    const [w, d, h] = a.size;
    const thin = Math.min(w, d, h);
    if (thin < 0.8) return `Part "${name}" is only ${thin.toFixed(2)} mm thick in one direction.`;
    if (h > 3 * Math.min(w, d) && h > 20) {
      return `Part "${name}" is tall and narrow (${w.toFixed(0)} x ${d.toFixed(0)} footprint, ${h.toFixed(0)} tall).`;
    }
  }
  const sizes = Object.values(info).map((a) => a.size);
  const width = sizes.reduce((s, z) => s + z[0], 0) + GAP * (sizes.length - 1);
  const depth = Math.max(...sizes.map((z) => z[1]));
  const tall = Math.max(...sizes.map((z) => z[2]));
  if (width > BED[0] || depth > BED[1] || tall > BED[2]) return `The layout is bigger than the print bed.`;
  return null;
}

function build(code, values) {
  const parts = runCode(code, values);
  const info = {};
  for (const [n, s] of Object.entries(parts)) info[n] = analyze(s);
  return info;
}

const rows = [];
for (const t of TEMPLATES) {
  const defaults = Object.fromEntries(t.params.map((p) => [p.key, p.default]));
  const cases = [
    ["defaults", defaults],
    ["all-min", Object.fromEntries(t.params.map((p) => [p.key, p.min]))],
    ["all-max", Object.fromEntries(t.params.map((p) => [p.key, p.max]))],
  ];
  for (const p of t.params) {
    cases.push([`${p.key}=min`, { ...defaults, [p.key]: p.min }]);
    cases.push([`${p.key}=max`, { ...defaults, [p.key]: p.max }]);
  }
  const bad = [];
  for (const [label, values] of cases) {
    try {
      const problem = checkParts(build(t.code, values));
      if (problem) throw new Error(problem);
    } catch (e) {
      bad.push(`${label}: ${String(e?.message ?? e).slice(0, 140)}`);
    }
  }
  rows.push({ template: t.id, tests: cases.length, failed: bad.length, first_problem: bad[0] ?? "-" });
}
console.table(rows);