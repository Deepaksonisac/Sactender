/* Standalone version of the Muse app's privileged host helpers.
   In the Muse app these ran in a separate host process; here they are plain
   in-process functions used by the OCR flow:
   - extractPageImages: pulls each scanned page's embedded image out of a
     PDF with PDF.js, downscales it and PNG-encodes it (for Tesseract OCR).
   - encodePng: raw RGBA pixels -> PNG bytes. */

import { deflateSync } from "node:zlib";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { WorkerMessageHandler } from "pdfjs-dist/legacy/build/pdf.worker.mjs";

/**
 * Host-only helpers for the actions bundle. The sandboxed action bundle
 * cannot use Node/Bun host modules (node:zlib) or move very large pixel
 * buffers across the privileged boundary, so two jobs live here:
 *  - encodePng: raw RGBA pixels -> PNG bytes (small callers).
 *  - extractPageImages: for scanned PDFs (no text layer), pull each page's
 *    embedded scan image out with PDF.js, downscale it and PNG-encode it,
 *    so the action can OCR the pages with vision inference. The heavy
 *    pixel buffers stay inside this process — only the PDF (in) and the
 *    much smaller PNGs (out) cross the boundary.
 */

(globalThis as unknown as { pdfjsWorker?: unknown }).pdfjsWorker = { WorkerMessageHandler };

const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = (CRC_TABLE[(c ^ (buf[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
export function encodePngBytes(width: number, height: number, rgba: Uint8Array): string {
  const stride = 1 + width * 4;
  const raw = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 6 })),
    pngChunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return Buffer.from(out).toString("base64");
}

interface PdfImage { width: number; height: number; kind?: number; data?: Uint8Array }

function imageToRgba(img: PdfImage): Uint8Array | null {
  const px = img.width * img.height;
  const data = img.data;
  if (!data) return null;
  if (img.kind === 3) return data.length >= px * 4 ? data : null; // RGBA
  const out = new Uint8Array(px * 4);
  if (img.kind === 2) { // RGB
    if (data.length < px * 3) return null;
    for (let i = 0; i < px; i++) { out[i * 4] = data[i * 3] ?? 0; out[i * 4 + 1] = data[i * 3 + 1] ?? 0; out[i * 4 + 2] = data[i * 3 + 2] ?? 0; out[i * 4 + 3] = 255; }
    return out;
  }
  if (img.kind === 1) { // Grayscale
    if (data.length < px) return null;
    for (let i = 0; i < px; i++) { const v = data[i] ?? 0; out[i * 4] = v; out[i * 4 + 1] = v; out[i * 4 + 2] = v; out[i * 4 + 3] = 255; }
    return out;
  }
  return null;
}

function downscaleRgba(width: number, height: number, rgba: Uint8Array, maxDim: number): { width: number; height: number; rgba: Uint8Array } {
  const scale = Math.min(1, maxDim / Math.max(width, height));
  if (scale >= 1) return { width, height, rgba };
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(height - 1, Math.floor(y / scale));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(width - 1, Math.floor(x / scale));
      const si = (sy * width + sx) * 4;
      const di = (y * w + x) * 4;
      out[di] = rgba[si] ?? 0; out[di + 1] = rgba[si + 1] ?? 0; out[di + 2] = rgba[si + 2] ?? 0; out[di + 3] = rgba[si + 3] ?? 255;
    }
  }
  return { width: w, height: h, rgba: out };
}

export async function extractPageImagesImpl(fileBase64: string, maxPages: number): Promise<{ pages: number; images: { page: number; pngBase64: string }[] }> {
  const bytes = Uint8Array.from(atob(fileBase64), (c) => c.charCodeAt(0));
  const task = getDocument({ data: bytes, isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const total = pdf.numPages;
    const limit = Math.min(total, Math.max(1, maxPages));
    const images: { page: number; pngBase64: string }[] = [];
    for (let p = 1; p <= limit; p++) {
      const page = await pdf.getPage(p);
      const ops = await page.getOperatorList();
      let best: PdfImage | null = null;
      for (let i = 0; i < ops.fnArray.length; i++) {
        if (ops.fnArray[i] !== OPS.paintImageXObject) continue;
        const name = String((ops.argsArray[i] as unknown[])[0] ?? "");
        if (!name) continue;
        const img = await new Promise<PdfImage | null>((resolve) => {
          try {
            (page as unknown as { objs: { get: (n: string, cb: (v: PdfImage | null) => void) => void } }).objs.get(name, (v) => resolve(v ?? null));
          } catch { resolve(null); }
        });
        if (img && img.width > 0 && img.height > 0 && (!best || img.width * img.height > best.width * best.height)) best = img;
      }
      if (!best) continue;
      const rgba = imageToRgba(best);
      if (!rgba) continue;
      const ds = downscaleRgba(best.width, best.height, rgba, 1600);
      images.push({ page: p, pngBase64: encodePngBytes(ds.width, ds.height, ds.rgba) });
    }
    return { pages: total, images };
  } finally {
    await task.destroy().catch(() => undefined);
  }
}
