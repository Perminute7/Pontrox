export type Unit = "mm" | "in";

// Angles, counts and ratios are not lengths and are never converted
const NON_LENGTH = /angle|deg|°|count|number|teeth|qty|quantity|ratio|percent|%|segments/i;
export const isLength = (label: string) => !NON_LENGTH.test(label);

export function toDisplay(v: number, unit: Unit, label: string) {
  return unit === "in" && isLength(label) ? Math.round((v / 25.4) * 1000) / 1000 : v;
}

export function fromDisplay(v: number, unit: Unit, label: string) {
  return unit === "in" && isLength(label) ? v * 25.4 : v;
}

export function fmtSize(size: number[], unit: Unit) {
  const k = unit === "in" ? 1 / 25.4 : 1;
  const d = unit === "in" ? 2 : 0;
  return `${size.map((n) => (n * k).toFixed(d)).join(" x ")} ${unit}`;
}