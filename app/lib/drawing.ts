import { parseStl } from "./exporters";
import type { Unit } from "./units";

type V3 = [number, number, number];
type Seg = [number, number, number, number];
type Edge = { a: number; b: number; t: number[] };
type Mesh = { verts: V3[]; normals: V3[]; edges: Edge[] };
type Txt = { x: number; y: number; text: string; h: number; rot: number; anchor: "start" | "middle" };
type Prims = { lines: Record<string, Seg[]>; texts: Txt[] };

const SHEET_W = 297;
const SHEET_H = 210;
const NICE = [10, 5, 2, 1, 0.5, 0.4, 0.2, 0.1, 0.05, 0.04, 0.02, 0.01, 0.005];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const esc = (s: string) => s.replace(/[<>&"']/g, "_");

function buildMesh(stls: ArrayBuffer[]): Mesh {
  const verts: V3[] = [];
  const normals: V3[] = [];
  const map = new Map<string, Edge>();
  for (const buf of stls) {
    const m = parseStl(buf);
    const off = verts.length;
    for (let i = 0; i < m.vertices.length; i += 3) verts.push([m.vertices[i], m.vertices[i + 1], m.vertices[i + 2]]);
    for (let i = 0; i < m.triangles.length; i += 3) {
      const ia = m.triangles[i] + off, ib = m.triangles[i + 1] + off, ic = m.triangles[i + 2] + off;
      const n = cross(sub(verts[ib], verts[ia]), sub(verts[ic], verts[ia]));
      const len = Math.hypot(n[0], n[1], n[2]);
      if (len < 1e-9) continue;
      const ti = normals.length;
      normals.push([n[0] / len, n[1] / len, n[2] / len]);
      const pairs: [number, number][] = [[ia, ib], [ib, ic], [ic, ia]];
      for (const [p, q] of pairs) {
        const a = Math.min(p, q), b = Math.max(p, q);
        const key = `${a}_${b}`;
        const e = map.get(key);
        if (e) e.t.push(ti);
        else map.set(key, { a, b, t: [ti] });
      }
    }
  }
  return { verts, normals, edges: [...map.values()] };
}

type ViewDef = { name: string; w: V3; up: V3 };
// w points from the part towards the viewer. Third-angle layout: front, top below it, right beside it.
const VIEWS: ViewDef[] = [
  { name: "FRONT", w: [0, -1, 0], up: [0, 0, 1] },
  { name: "TOP", w: [0, 0, 1], up: [0, 1, 0] },
  { name: "RIGHT", w: [1, 0, 0], up: [0, 0, 1] },
  { name: "ISOMETRIC", w: norm([1, -1, 1]), up: [0, 0, 1] },
];

function projectView(mesh: Mesh, v: ViewDef) {
  const right = norm(cross(v.up, v.w));
  const up = cross(v.w, right);
  const P = (p: V3): [number, number] => [dot(p, right), dot(p, up)];
  const vis: Seg[] = [];
  const hid: Seg[] = [];
  const EPS = 1e-6;
  for (const e of mesh.edges) {
    const f = e.t.map((t) => dot(mesh.normals[t], v.w));
    let feature = true;
    let silhouette = false;
    if (e.t.length === 2) {
      feature = dot(mesh.normals[e.t[0]], mesh.normals[e.t[1]]) < 0.866;
      silhouette = (f[0] > EPS && f[1] < -EPS) || (f[0] < -EPS && f[1] > EPS);
    }
    if (!feature && !silhouette) continue;
    const a = P(mesh.verts[e.a]);
    const b = P(mesh.verts[e.b]);
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02) continue;
    const seg: Seg = [a[0], a[1], b[0], b[1]];
    if (silhouette || f.some((x) => x > EPS)) vis.push(seg);
    else hid.push(seg);
  }
  return { vis, hid };
}

function dedupe(segs: Seg[]): Seg[] {
  const seen = new Set<string>();
  const out: Seg[] = [];
  for (const s of segs) {
    const k1 = `${s[0].toFixed(2)},${s[1].toFixed(2)},${s[2].toFixed(2)},${s[3].toFixed(2)}`;
    const k2 = `${s[2].toFixed(2)},${s[3].toFixed(2)},${s[0].toFixed(2)},${s[1].toFixed(2)}`;
    if (seen.has(k1) || seen.has(k2)) continue;
    seen.add(k1);
    out.push(s);
  }
  return out;
}

function toSvg(P: Prims): string {
  const style: Record<string, string> = {
    VISIBLE: 'stroke="#111" stroke-width="0.3"',
    HIDDEN: 'stroke="#777" stroke-width="0.18" stroke-dasharray="1.4 0.9"',
    DIM: 'stroke="#2f6f62" stroke-width="0.15"',
    FRAME: 'stroke="#111" stroke-width="0.5"',
  };
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET_W}mm" height="${SHEET_H}mm" viewBox="0 0 ${SHEET_W} ${SHEET_H}" font-family="Arial, Helvetica, sans-serif">`,
    `<rect width="${SHEET_W}" height="${SHEET_H}" fill="#fff"/>`,
  ];
  for (const [layer, segs] of Object.entries(P.lines)) {
    if (!segs.length) continue;
    const d = segs.map((s) => `M${s[0].toFixed(2)} ${s[1].toFixed(2)}L${s[2].toFixed(2)} ${s[3].toFixed(2)}`).join("");
    out.push(`<path d="${d}" fill="none" ${style[layer] ?? ""} stroke-linecap="round"/>`);
  }
  for (const t of P.texts) {
    const rot = t.rot ? ` transform="rotate(${-t.rot} ${t.x.toFixed(2)} ${t.y.toFixed(2)})"` : "";
    out.push(
      `<text x="${t.x.toFixed(2)}" y="${t.y.toFixed(2)}" font-size="${t.h}" text-anchor="${t.anchor}" fill="#111"${rot}>${esc(t.text)}</text>`
    );
  }
  out.push("</svg>");
  return out.join("\n");
}

function toDxf(P: Prims): string {
  const f = (n: number) => n.toFixed(3);
  const out: string[] = ["0", "SECTION", "2", "ENTITIES"];
  for (const [layer, segs] of Object.entries(P.lines)) {
    for (const s of segs) {
      out.push("0", "LINE", "8", layer, "10", f(s[0]), "20", f(SHEET_H - s[1]), "30", "0", "11", f(s[2]), "21", f(SHEET_H - s[3]), "31", "0");
    }
  }
  for (const t of P.texts) {
    out.push("0", "TEXT", "8", "TEXT", "10", f(t.x), "20", f(SHEET_H - t.y), "30", "0", "40", f(t.h), "1", t.text.replace(/[^\x20-\x7e]/g, ""));
    if (t.rot) out.push("50", String(t.rot));
  }
  out.push("0", "ENDSEC", "0", "EOF");
  return out.join("\n");
}

// Builds a simple A4 drawing: front, top, right and isometric views with overall dimensions and a title block
export function buildDrawing(stls: ArrayBuffer[], opts: { title: string; unit: Unit }): { svg: string; dxf: string; scale: string } {
  const mesh = buildMesh(stls);
  if (!mesh.edges.length) throw new Error("There is nothing to draw yet.");

  const views = VIEWS.map((def) => {
    const pr = projectView(mesh, def);
    const vis = dedupe(pr.vis);
    let hid = dedupe(pr.hid);
    if (hid.length > 4000) hid = [];
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (const s of vis.concat(hid)) {
      minx = Math.min(minx, s[0], s[2]);
      maxx = Math.max(maxx, s[0], s[2]);
      miny = Math.min(miny, s[1], s[3]);
      maxy = Math.max(maxy, s[1], s[3]);
    }
    if (!Number.isFinite(minx)) {
      minx = 0;
      miny = 0;
      maxx = 1;
      maxy = 1;
    }
    return { name: def.name, vis, hid, minx, miny, maxx, maxy, w: Math.max(maxx - minx, 0.01), h: Math.max(maxy - miny, 0.01) };
  });
  const [front, top, right, iso] = views;
  type View = (typeof views)[number];

  const col1 = Math.max(front.w, top.w);
  const col2 = Math.max(right.w, iso.w);
  const row1 = Math.max(front.h, right.h);
  const row2 = Math.max(top.h, iso.h);
  const fit = Math.min((SHEET_W - 28 - 44) / (col1 + col2), (154 - 44) / (row1 + row2));
  const s = NICE.find((n) => n <= fit) ?? NICE[NICE.length - 1];
  const scaleText = s >= 1 ? `${s}:1` : `1:${+(1 / s).toFixed(1)}`;

  const x1 = 26;
  const x2 = x1 + col1 * s + 34;
  const y1 = 20;
  const y2 = y1 + row1 * s + 30;

  const P: Prims = { lines: { VISIBLE: [], HIDDEN: [], DIM: [], FRAME: [] }, texts: [] };
  const fmt = (v: number) => (opts.unit === "in" ? (v / 25.4).toFixed(2) : String(Math.round(v * 10) / 10));

  const place = (v: View, cx: number, cy: number, cw: number, ch: number) => {
    const ox = cx + ((cw - v.w) * s) / 2;
    const oy = cy + ((ch - v.h) * s) / 2;
    const X = (x: number) => ox + (x - v.minx) * s;
    const Y = (y: number) => oy + (v.maxy - y) * s;
    for (const g of v.vis) P.lines.VISIBLE.push([X(g[0]), Y(g[1]), X(g[2]), Y(g[3])]);
    for (const g of v.hid) P.lines.HIDDEN.push([X(g[0]), Y(g[1]), X(g[2]), Y(g[3])]);
    P.texts.push({ x: X(v.minx), y: Y(v.miny) + 16, text: v.name, h: 3.5, rot: 0, anchor: "start" });
    return { X, Y };
  };
  const dimH = (xa: number, xb: number, y: number, value: number) => {
    P.lines.DIM.push([xa, y, xb, y], [xa, y - 1.5, xa, y + 1.5], [xb, y - 1.5, xb, y + 1.5]);
    P.texts.push({ x: (xa + xb) / 2, y: y - 1.2, text: fmt(value), h: 3, rot: 0, anchor: "middle" });
  };
  const dimV = (x: number, ya: number, yb: number, value: number) => {
    P.lines.DIM.push([x, ya, x, yb], [x - 1.5, ya, x + 1.5, ya], [x - 1.5, yb, x + 1.5, yb]);
    P.texts.push({ x: x - 1.2, y: (ya + yb) / 2, text: fmt(value), h: 3, rot: 90, anchor: "middle" });
  };

  const fp = place(front, x1, y1, col1, row1);
  dimH(fp.X(front.minx), fp.X(front.maxx), fp.Y(front.miny) + 9, front.w);
  dimV(fp.X(front.minx) - 9, fp.Y(front.maxy), fp.Y(front.miny), front.h);

  const tp = place(top, x1, y2, col1, row2);
  dimV(tp.X(top.maxx) + 9, tp.Y(top.maxy), tp.Y(top.miny), top.h);

  place(right, x2, y1, col2, row1);
  place(iso, x2, y2, col2, row2);

  // Sheet frame and title block
  const fr = P.lines.FRAME;
  fr.push([8, 8, 289, 8], [289, 8, 289, 202], [289, 202, 8, 202], [8, 202, 8, 8]);
  const tb = { x: 193, y: 176, w: 96, h: 26 };
  fr.push(
    [tb.x, tb.y, tb.x + tb.w, tb.y],
    [tb.x, tb.y, tb.x, tb.y + tb.h],
    [tb.x, tb.y + 12, tb.x + tb.w, tb.y + 12],
    [tb.x + 48, tb.y + 12, tb.x + 48, tb.y + tb.h]
  );
  const date = new Date().toISOString().slice(0, 10);
  P.texts.push(
    { x: tb.x + 3, y: tb.y + 8, text: opts.title.slice(0, 30), h: 5, rot: 0, anchor: "start" },
    { x: tb.x + 3, y: tb.y + 19, text: `Scale ${scaleText}`, h: 3.5, rot: 0, anchor: "start" },
    { x: tb.x + 51, y: tb.y + 19, text: `Units: ${opts.unit}`, h: 3.5, rot: 0, anchor: "start" },
    { x: tb.x + 51, y: tb.y + 24, text: date, h: 3, rot: 0, anchor: "start" },
    { x: 12, y: 199, text: "Generated by Pontrox. Geometry needs engineering review before manufacture.", h: 2.4, rot: 0, anchor: "start" }
  );

  return { svg: toSvg(P), dxf: toDxf(P), scale: scaleText };
}

// Opens the drawing in a new window and starts the print dialog (choose "Save as PDF")
export function printSvg(svg: string, title: string) {
  const w = window.open("", "_blank");
  if (!w) throw new Error("The browser blocked the pop-up. Allow pop-ups for this site and try again.");
  w.document.write(
    `<!doctype html><html><head><title>${esc(title)}</title><style>@page{size:A4 landscape;margin:0}html,body{margin:0}svg{width:297mm;height:210mm;display:block}</style></head><body>${svg}</body></html>`
  );
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}