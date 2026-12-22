// pdfjs-dist ships types for its main entry only; the legacy worker entry is
// imported for its registration side effect (it sets
// globalThis.pdfjsWorker.WorkerMessageHandler, which PDF.js then uses as its
// main-thread worker instead of dynamically importing a worker file).
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
