import JSZip from "jszip";

type Mesh = { vertices: number[]; triangles: number[] };
type NamedStl = { name: string; stl: ArrayBuffer };

// Reads a binary or ASCII STL and merges identical corner points
export function parseStl(buf: ArrayBuffer): Mesh {
  const view = new DataView(buf);
  const n = buf.byteLength >= 84 ? view.getUint32(80, true) : 0;
  const isBinary = buf.byteLength >= 84 && 84 + n * 50 === buf.byteLength;
  const ids = new Map<string, number>();
  const vertices: number[] = [];
  const triangles: number[] = [];
  const add = (x: number, y: number, z: number) => {
    const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = vertices.length / 3;
      ids.set(key, id);
      vertices.push(x, y, z);
    }
    return id;
  };
  const tri = (a: number, b: number, c: number) => {
    if (a !== b && b !== c && a !== c) triangles.push(a, b, c);
  };
  if (isBinary) {
    for (let i = 0; i < n; i++) {
      const o = 84 + i * 50 + 12;
      const p = (k: number) => add(view.getFloat32(o + k, true), view.getFloat32(o + k + 4, true), view.getFloat32(o + k + 8, true));
      tri(p(0), p(12), p(24));
    }
  } else {
    const text = new TextDecoder().decode(buf);
    const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
    const ids3: number[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      ids3.push(add(+m[1], +m[2], +m[3]));
      if (ids3.length === 3) {
        tri(ids3[0], ids3[1], ids3[2]);
        ids3.length = 0;
      }
    }
  }
  return { vertices, triangles };
}

const esc = (s: string) => s.replace(/[<>&"']/g, "_");

export function toObj(parts: NamedStl[]): string {
  const lines = ["# Exported from Pontrox (millimetres)"];
  let offset = 0;
  for (const p of parts) {
    const m = parseStl(p.stl);
    lines.push(`o ${esc(p.name)}`);
    for (let i = 0; i < m.vertices.length; i += 3) {
      lines.push(`v ${m.vertices[i].toFixed(4)} ${m.vertices[i + 1].toFixed(4)} ${m.vertices[i + 2].toFixed(4)}`);
    }
    for (let i = 0; i < m.triangles.length; i += 3) {
      lines.push(`f ${m.triangles[i] + 1 + offset} ${m.triangles[i + 1] + 1 + offset} ${m.triangles[i + 2] + 1 + offset}`);
    }
    offset += m.vertices.length / 3;
  }
  return lines.join("\n");
}

export async function to3mf(parts: NamedStl[]): Promise<Blob> {
  const objects: string[] = [];
  const items: string[] = [];
  parts.forEach((p, i) => {
    const m = parseStl(p.stl);
    const id = i + 1;
    const v: string[] = [];
    for (let k = 0; k < m.vertices.length; k += 3) {
      v.push(`<vertex x="${m.vertices[k].toFixed(4)}" y="${m.vertices[k + 1].toFixed(4)}" z="${m.vertices[k + 2].toFixed(4)}"/>`);
    }
    const t: string[] = [];
    for (let k = 0; k < m.triangles.length; k += 3) {
      t.push(`<triangle v1="${m.triangles[k]}" v2="${m.triangles[k + 1]}" v3="${m.triangles[k + 2]}"/>`);
    }
    objects.push(
      `<object id="${id}" name="${esc(p.name)}" type="model"><mesh><vertices>${v.join("")}</vertices><triangles>${t.join("")}</triangles></mesh></object>`
    );
    items.push(`<item objectid="${id}"/>`);
  });

  const model =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">` +
    `<metadata name="Application">Pontrox</metadata><resources>${objects.join("")}</resources><build>${items.join("")}</build></model>`;
  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
  const rels =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;

  const zip = new JSZip();
  zip.file("[Content_Types].xml", contentTypes);
  zip.file("_rels/.rels", rels);
  zip.file("3D/3dmodel.model", model);
  return zip.generateAsync({ type: "blob", mimeType: "model/3mf", compression: "DEFLATE" });
}