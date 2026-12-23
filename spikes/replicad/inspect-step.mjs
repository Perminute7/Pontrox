// Run from /workspaces/Pontrox/spikes/replicad:   node inspect-step.mjs samples/yourpart.step
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import opencascade from "./node_modules/replicad-opencascadejs/dist/replicad_single.js";
import * as replicad from "replicad";

const file = process.argv[2];
if (!file) {
  console.log("Usage: node inspect-step.mjs samples/part.step");
  process.exit(1);
}

replicad.setOC(await opencascade());
const fmt = (v) => (Array.isArray(v) ? v.map((n) => Number(n).toFixed(1)).join(", ") : String(v));

const shape = await replicad.importSTEP(new Blob([readFileSync(file)]));
const bb = shape.boundingBox;
console.log(`Imported. Size: ${[bb.width, bb.height, bb.depth].map((n) => n.toFixed(2)).join(" x ")} (units as in the file, normally mm)`);

const faces = shape.faces;
const counts = {};
for (const f of faces) counts[f.geomType] = (counts[f.geomType] ?? 0) + 1;
console.log(`Faces: ${faces.length}`, counts);

console.log("\nCylindrical faces (likely holes, bosses or rounded edges):");
let shown = 0;
for (const f of faces) {
  if (!String(f.geomType).toUpperCase().startsWith("CYLIN")) continue;
  const b = f.boundingBox;
  console.log(`  size ${[b.width, b.height, b.depth].map((n) => n.toFixed(1)).join(" x ")}  centre ${fmt(b.center)}`);
  if (++shown >= 15) break;
}
if (shown === 0) console.log("  none found");

// Can we change it? Cut a 6 mm hole straight through the middle and write a new STEP file.
const c = bb.center;
const [cx, cy] = Array.isArray(c) ? c : [0, 0];
const hole = replicad.makeCylinder(3, 5000, [cx, cy, -2500]);
const changed = shape.cut(hole);
mkdirSync("../../tests/out", { recursive: true });
writeFileSync("../../tests/out/imported_with_hole.step", Buffer.from(await changed.blobSTEP().arrayBuffer()));
console.log("\nCut test passed: tests/out/imported_with_hole.step written (open it in SolidWorks to see the 6 mm hole).");