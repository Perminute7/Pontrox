// Takes a small JPEG snapshot of the 3D view (returns null if it can't)
export function captureThumb(): string | null {
  try {
    const src = document.querySelector("#viewer canvas") as HTMLCanvasElement | null;
    if (!src || !src.width || !src.height) return null;
    const w = 320;
    const h = Math.max(1, Math.round((320 * src.height) / src.width));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#f3f4f6";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(src, 0, 0, w, h);
    return c.toDataURL("image/jpeg", 0.7);
  } catch {
    return null;
  }
}