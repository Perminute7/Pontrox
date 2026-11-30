export type PieceInfo = { min: number[]; max: number[]; size: number[] };

// Splits an ASCII STL into separate connected pieces and returns each one's bounding box.
export function analyzeStl(buf: Buffer): PieceInfo[] {
  const text = buf.toString("utf8");
  const parent: number[] = [];
  const coords: number[][] = [];
  const ids = new Map<string, number>();

  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const union = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  const idOf = (x: string, y: string, z: string) => {
    const k = `${(+x).toFixed(4)},${(+y).toFixed(4)},${(+z).toFixed(4)}`;
    let id = ids.get(k);
    if (id === undefined) {
      id = parent.length;
      ids.set(k, id);
      parent.push(id);
      coords.push([+x, +y, +z]);
    }
    return id;
  };

  const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
  let m: RegExpExecArray | null;
  let tri: number[] = [];
  while ((m = re.exec(text))) {
    tri.push(idOf(m[1], m[2], m[3]));
    if (tri.length === 3) {
      union(tri[0], tri[1]);
      union(tri[1], tri[2]);
      tri = [];
    }
  }

  const boxes = new Map<number, { min: number[]; max: number[] }>();
  coords.forEach((c, id) => {
    const r = find(id);
    let b = boxes.get(r);
    if (!b) {
      b = { min: [...c], max: [...c] };
      boxes.set(r, b);
    }
    for (let i = 0; i < 3; i++) {
      b.min[i] = Math.min(b.min[i], c[i]);
      b.max[i] = Math.max(b.max[i], c[i]);
    }
  });

  return [...boxes.values()].map((b) => ({
    min: b.min,
    max: b.max,
    size: b.max.map((v, i) => v - b.min[i]),
  }));
}

// Returns a message for the AI describing the problem, or null if the layout is fine.
export function checkParts(pieces: PieceInfo[], expected: number): string | null {
  if (pieces.length !== expected) {
    return `The design should be ${expected} separate printable part(s) but it builds as ${pieces.length} separate pieces. Make every part ONE connected solid by overlapping joined shapes by at least 0.5 mm inside union().`;
  }

  const floor = Math.min(...pieces.map((p) => p.min[2]));
  const high = pieces.findIndex((p) => p.min[2] - floor > 0.5);
  if (high >= 0) {
    return `Part ${high + 1} sits ${(pieces[high].min[2] - floor).toFixed(1)} mm higher than the others. Place every part with its lowest point at z = 0 so all parts lie flat on the build plate.`;
  }

  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i];
      const b = pieces[j];
      const dx = Math.max(a.min[0] - b.max[0], b.min[0] - a.max[0]);
      const dy = Math.max(a.min[1] - b.max[1], b.min[1] - a.max[1]);
      if (Math.max(dx, dy) < 2) {
        return `Parts ${i + 1} and ${j + 1} overlap or are less than 2 mm apart on the build plate. Lay the parts out side by side with at least 10 mm between them.`;
      }
    }
  }

      for (let i = 0; i < pieces.length; i++) {
    const [w, d, h] = pieces[i].size;
    const base = Math.min(w, d);
    if (h > 3 * base && h > 20) {
      return `Part ${i + 1} is ${w.toFixed(0)} x ${d.toFixed(0)} mm on the plate but ${h.toFixed(0)} mm tall, so it would print standing on a thin edge. Rotate it so its largest flat face lies on the build plate (lowest point at z = 0).`;
    }
  }

    const w = Math.max(...pieces.map((p) => p.max[0])) - Math.min(...pieces.map((p) => p.min[0]));
  const d = Math.max(...pieces.map((p) => p.max[1])) - Math.min(...pieces.map((p) => p.min[1]));
  const tall = Math.max(...pieces.map((p) => p.max[2])) - floor;
  if (w > 220 || d > 220 || tall > 250) {
    return `The whole layout is ${w.toFixed(0)} x ${d.toFixed(0)} x ${tall.toFixed(0)} mm, bigger than a typical 220 x 220 x 250 mm print bed. Use smaller default sizes or arrange the parts more compactly.`;
  }

  return null;
}