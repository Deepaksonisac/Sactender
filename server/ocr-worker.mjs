/* OCR worker thread (Tesseract.js, English).
   Runs in its own thread on purpose: if OCR fails or the Tesseract worker
   dies, only this thread ends — the API server process keeps running and
   the caller receives a clean error message.
   Language data: the project bundles server/ocr-data/eng.traineddata.gz
   (best_int English model), so OCR works offline with no download. If that
   file is unavailable at runtime, it falls back to the Tesseract CDN. */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parentPort, workerData } from "node:worker_threads";
import { createWorker } from "tesseract.js";

const here = dirname(fileURLToPath(import.meta.url));
const localData = join(here, "ocr-data", "eng.traineddata.gz");

async function makeWorker() {
  if (existsSync(localData)) {
    return createWorker("eng", undefined, {
      langPath: join(here, "ocr-data"),
      cachePath: workerData.cachePath,
      gzip: true,
    });
  }
  return createWorker("eng", undefined, { cachePath: workerData.cachePath });
}

parentPort.once("message", async ({ images }) => {
  let worker;
  try {
    worker = await makeWorker();
    const pages = [];
    for (const img of images) {
      const buf = Buffer.from(img.dataBase64, "base64");
      const { data } = await worker.recognize(buf);
      const m = /Page\s+(\d+)/i.exec(img.caption ?? "");
      pages.push(`[Page ${m ? m[1] : pages.length + 1}]\n${(data.text ?? "").trim()}`);
    }
    parentPort.postMessage({ ok: true, text: pages.join("\n") });
  } catch (e) {
    parentPort.postMessage({ ok: false, error: e instanceof Error ? e.message : String(e) });
  } finally {
    if (worker) await worker.terminate().catch(() => undefined);
  }
});
