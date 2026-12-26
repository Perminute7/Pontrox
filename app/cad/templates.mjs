// Ready-made parametric parts. Every template is checked (one connected solid,
// every slider at its minimum and maximum) by spikes/replicad/check-templates.mjs.
export const CORE_TEMPLATES = [
  {
    id: "spacer",
    name: "spacer",
    title: "Spacer / washer",
    blurb: "A round spacer with a centre hole, for lifting, aligning or padding parts.",
    notes: "A round spacer. The outside diameter is the hole diameter plus twice the wall thickness.",
    params: [
      { key: "bore", label: "Hole diameter", min: 3, max: 20, step: 0.5, default: 8 },
      { key: "wall", label: "Wall thickness", min: 2, max: 8, step: 0.5, default: 4 },
      { key: "height", label: "Height", min: 2, max: 30, step: 1, default: 8 },
    ],
    code: `
const outerR = p.bore / 2 + p.wall;
const body = makeCylinder(outerR, p.height);
const hole = makeCylinder(p.bore / 2, p.height + 2, [0, 0, -1]);
return { spacer: body.cut(hole) };
`,
  },
  {
    id: "l-bracket",
    name: "l_bracket",
    title: "L-bracket",
    blurb: "Two plates at 90 degrees with screw holes, for corners and shelves.",
    notes: "An L-shaped bracket with two screw holes in the base and one in the upright.",
    params: [
      { key: "base_length", label: "Base length", min: 30, max: 120, step: 5, default: 60 },
      { key: "width", label: "Width", min: 20, max: 60, step: 5, default: 30 },
      { key: "height", label: "Upright height", min: 20, max: 80, step: 5, default: 50 },
      { key: "thickness", label: "Thickness", min: 2, max: 8, step: 0.5, default: 4 },
      { key: "hole", label: "Hole diameter", min: 3, max: 8, step: 0.5, default: 4.5 },
    ],
    code: `
const L = p.base_length, W = p.width, H = p.height, t = p.thickness, r = p.hole / 2;
const base = drawRectangle(L, W).sketchOnPlane('XY').extrude(t).translate([L / 2, W / 2, 0]);
const wall = drawRectangle(t, W).sketchOnPlane('XY').extrude(H).translate([t / 2, W / 2, 0]);
let part = base.fuse(wall);
const usable = L - t;
const hx = [t + usable * 0.3, t + usable * 0.75];
for (const x of hx) {
  part = part.cut(makeCylinder(r, t + 2, [x, W / 2, -1]));
}
const hz = t + (H - t) * 0.6;
part = part.cut(makeCylinder(r, t + 2, [-1, W / 2, hz], [1, 0, 0]));
return { bracket: part };
`,
  },
  {
    id: "mount-plate",
    name: "mounting_plate",
    title: "Mounting plate",
    blurb: "A flat plate with four corner screw holes, for fixing things to a surface.",
    notes: "A rounded plate with a screw hole near each corner.",
    params: [
      { key: "length", label: "Length", min: 40, max: 150, step: 5, default: 80 },
      { key: "width", label: "Width", min: 30, max: 100, step: 5, default: 50 },
      { key: "thickness", label: "Thickness", min: 2, max: 10, step: 0.5, default: 4 },
      { key: "hole", label: "Hole diameter", min: 3, max: 10, step: 0.5, default: 5 },
      { key: "inset", label: "Hole distance from edge", min: 6, max: 15, step: 0.5, default: 8 },
    ],
    code: `
const L = p.length, W = p.width, r = p.hole / 2;
let plate = drawRoundedRectangle(L, W, 3).sketchOnPlane('XY').extrude(p.thickness);
const dx = L / 2 - p.inset, dy = W / 2 - p.inset;
for (const sx of [-1, 1]) {
  for (const sy of [-1, 1]) {
    plate = plate.cut(makeCylinder(r, p.thickness + 2, [sx * dx, sy * dy, -1]));
  }
}
return { plate };
`,
  },
  {
    id: "tray",
    name: "open_tray",
    title: "Open tray",
    blurb: "A box with no lid, for screws, small parts or a circuit board.",
    notes: "An open-top tray with rounded corners. Wall and floor thickness are set separately.",
    params: [
      { key: "length", label: "Length", min: 40, max: 150, step: 5, default: 80 },
      { key: "width", label: "Width", min: 30, max: 120, step: 5, default: 50 },
      { key: "height", label: "Height", min: 10, max: 60, step: 5, default: 25 },
      { key: "wall", label: "Wall thickness", min: 1.2, max: 4, step: 0.2, default: 2 },
      { key: "floor", label: "Floor thickness", min: 1.2, max: 4, step: 0.2, default: 2 },
    ],
    code: `
const outer = drawRoundedRectangle(p.length, p.width, 4).sketchOnPlane('XY').extrude(p.height);
const inner = drawRoundedRectangle(p.length - 2 * p.wall, p.width - 2 * p.wall, 2).sketchOnPlane('XY', p.floor).extrude(p.height);
return { tray: outer.cut(inner) };
`,
  },
  {
    id: "pipe-clip",
    name: "pipe_clip",
    title: "Pipe clip",
    blurb: "A C-shaped clip that holds a pipe or tube, with two screw tabs.",
    notes: "A snap-in pipe clip. The opening is 75% of the pipe diameter, and the tabs have one screw hole each.",
    params: [
      { key: "pipe", label: "Pipe diameter", min: 10, max: 50, step: 1, default: 25 },
      { key: "wall", label: "Clip wall thickness", min: 2, max: 6, step: 0.5, default: 3 },
      { key: "width", label: "Clip width", min: 8, max: 30, step: 1, default: 12 },
      { key: "tab", label: "Tab length", min: 10, max: 25, step: 1, default: 15 },
      { key: "hole", label: "Screw hole diameter", min: 3, max: 6, step: 0.5, default: 4 },
    ],
    code: `
const pipeR = p.pipe / 2;
const outerR = pipeR + p.wall;
const ring = makeCylinder(outerR, p.width).cut(makeCylinder(pipeR, p.width + 2, [0, 0, -1]));
const plateY = -(outerR + p.wall) + (p.wall + 1) / 2;
const plate = drawRectangle(2 * (outerR + p.tab), p.wall + 1).sketchOnPlane('XY').extrude(p.width).translate([0, plateY, 0]);
let clip = ring.fuse(plate);
for (const sx of [-1, 1]) {
  const x = sx * (outerR + p.tab / 2);
  clip = clip.cut(makeCylinder(p.hole / 2, p.wall + 3, [x, -(outerR + p.wall) - 1, p.width / 2], [0, 1, 0]));
}
const slot = drawRectangle(p.pipe * 0.75, outerR + 2).sketchOnPlane('XY').extrude(p.width + 2).translate([0, (outerR + 2) / 2, -1]);
return { clip: clip.cut(slot) };
`,
  },
];

import { MORE_TEMPLATES } from "./templates-more.mjs";
export const TEMPLATES = [...CORE_TEMPLATES, ...MORE_TEMPLATES];