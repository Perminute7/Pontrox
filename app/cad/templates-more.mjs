// Extra ready-made parts. Checked by spikes/replicad/check-templates.mjs like the others.
export const MORE_TEMPLATES = [
  {
    id: "gear",
    name: "spur_gear",
    title: "Spur gear",
    blurb: "A simple flat-toothed gear with a centre hole, for light mechanisms and demos.",
    notes: "A simplified spur gear with straight-sided teeth. Good for decoration, models and light loads, not for precision drives.",
    params: [
      { key: "teeth", label: "Number of teeth", min: 12, max: 48, step: 1, default: 20 },
      { key: "module", label: "Module", min: 1.5, max: 4, step: 0.5, default: 2 },
      { key: "thickness", label: "Thickness", min: 3, max: 20, step: 1, default: 6 },
      { key: "bore", label: "Hole diameter", min: 3, max: 8, step: 0.5, default: 5 },
    ],
    code: `
const N = Math.round(p.teeth), m = p.module;
const rootR = m * (N / 2 - 1.25), tipR = m * (N / 2 + 1);
const a = (2 * Math.PI) / N;
const pt = (r, ang) => [r * Math.cos(ang), r * Math.sin(ang)];
let pen = draw(pt(rootR, 0));
for (let i = 0; i < N; i++) {
  const t = i * a;
  pen = pen.lineTo(pt(rootR, t + 0.1 * a)).lineTo(pt(tipR, t + 0.28 * a)).lineTo(pt(tipR, t + 0.52 * a)).lineTo(pt(rootR, t + 0.7 * a));
  if (i < N - 1) pen = pen.lineTo(pt(rootR, t + a));
}
const outline = pen.close();
const body = outline.sketchOnPlane('XY').extrude(p.thickness);
const hole = makeCylinder(p.bore / 2, p.thickness + 2, [0, 0, -1]);
return { gear: body.cut(hole) };
`,
  },
  {
    id: "phone-stand",
    name: "phone_stand",
    title: "Phone stand",
    blurb: "A base with a tilted back rest and a front lip, for a phone or small tablet.",
    notes: "A one-piece stand. The tilt angle is measured from flat, so 68 degrees leans back about 22 degrees from upright.",
    params: [
      { key: "width", label: "Width", min: 60, max: 100, step: 5, default: 80 },
      { key: "depth", label: "Base depth", min: 60, max: 110, step: 5, default: 90 },
      { key: "back_height", label: "Back rest height", min: 60, max: 130, step: 5, default: 100 },
      { key: "tilt", label: "Tilt angle", min: 55, max: 80, step: 1, default: 68 },
      { key: "thickness", label: "Thickness", min: 3, max: 8, step: 0.5, default: 5 },
      { key: "lip", label: "Front lip height", min: 6, max: 20, step: 1, default: 10 },
    ],
    code: `
const W = p.width, D = p.depth, H = p.back_height, t = p.thickness;
const base = drawRectangle(W, D).sketchOnPlane('XY').extrude(t);
const back = drawRectangle(W, H).sketchOnPlane('XY').extrude(t).translate([0, H / 2, 0]).rotate(p.tilt, [0, 0, 0], [1, 0, 0]).translate([0, D / 2 - 12, 0]);
const lip = drawRectangle(W, t).sketchOnPlane('XY').extrude(p.lip).translate([0, -D / 2 + t / 2, 0]);
return { stand: base.fuse(back).fuse(lip) };
`,
  },
  {
    id: "enclosure",
    name: "enclosure",
    title: "Enclosure with lid",
    blurb: "A box and a lid with an inner lip, for electronics and small parts.",
    notes: "Two parts: the box and a lid with a lip that fits inside it. The clearance sets how loose the lid fits.",
    params: [
      { key: "length", label: "Length", min: 50, max: 100, step: 5, default: 80 },
      { key: "width", label: "Width", min: 35, max: 80, step: 5, default: 50 },
      { key: "height", label: "Box height", min: 15, max: 60, step: 5, default: 28 },
      { key: "wall", label: "Wall thickness", min: 1.6, max: 4, step: 0.2, default: 2 },
      { key: "clearance", label: "Lid clearance", min: 0.2, max: 0.6, step: 0.1, default: 0.3 },
    ],
    code: `
const L = p.length, W = p.width, H = p.height, w = p.wall, c = p.clearance;
const outer = drawRoundedRectangle(L, W, 4).sketchOnPlane('XY').extrude(H);
const cavity = drawRoundedRectangle(L - 2 * w, W - 2 * w, 2).sketchOnPlane('XY', w).extrude(H);
const box = outer.cut(cavity);
const plate = drawRoundedRectangle(L, W, 4).sketchOnPlane('XY').extrude(w);
const lip = drawRoundedRectangle(L - 2 * w - 2 * c, W - 2 * w - 2 * c, 2).sketchOnPlane('XY', w - 1).extrude(5);
return { box, lid: plate.fuse(lip) };
`,
  },
];