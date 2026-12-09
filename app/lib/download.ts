import JSZip from "jszip";

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function saveBuffer(buf: ArrayBuffer, filename: string) {
  saveBlob(new Blob([buf]), filename);
}

export function saveText(text: string, filename: string) {
  saveBlob(new Blob([text], { type: "text/plain" }), filename);
}

export async function saveZip(files: Record<string, ArrayBuffer | string>, filename: string) {
  const zip = new JSZip();
  for (const [name, data] of Object.entries(files)) zip.file(name, data);
  saveBlob(await zip.generateAsync({ type: "blob" }), filename);
}