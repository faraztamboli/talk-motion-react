/**
 * The pages of a PDF as pictures, drawn on this device (Deaf-first WP14).
 *
 * Nothing is sent anywhere by this file: the PDF is opened in the browser by pdf.js (Mozilla,
 * Apache-2.0, loaded only when a PDF is chosen) and each page is drawn and saved as a JPEG, the
 * same kind of picture a photo becomes. The pictures are what the person later chooses to send.
 *
 * pdf.js is told not to build code from the file (`isEvalSupported: false`), not to fetch
 * anything a file points to, and not to run forms (XFA). A page is a picture of what the PDF
 * shows: text that is in the file but not shown is not in it.
 */
import shrinkImage, { MAX_SIDE } from "./shrinkImage";

/** Whether this build can open PDFs. One place to say no, should the library ever be left out. */
export const PDF_PAGES = true;

/** Larger files are refused before they are opened: a phone runs out of memory on them. */
export const MAX_PDF_BYTES = 20 * 1024 * 1024;

export function isPdf(file) {
  return Boolean(file) && (file.type === "application/pdf" || /\.pdf$/i.test(file.name || ""));
}

async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    // Built by Vite into an ordinary script of this site (no file is fetched from elsewhere).
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker"),
  ]);
  return { pdfjs, makeWorker: () => new worker.default() };
}

function toBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
}

/**
 * { pages, total }: the first `maxPages` pages as JPEG files small enough to send, and how many
 * pages the PDF has. Throws with a sentence a person can act on.
 */
export async function pdfToPages(file, { maxPages, load = loadPdfjs } = {}) {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error(`\u201c${file.name}\u201d is too large to open here (20 MB at most). Take photos of the pages instead.`);
  }
  let lib;
  try {
    lib = await load();
  } catch {
    throw new Error("The part of the app that opens PDFs could not be loaded. Check your connection, or take photos of the pages instead.");
  }
  const { pdfjs, makeWorker } = lib;
  const port = makeWorker();
  const worker = new pdfjs.PDFWorker({ port });
  let doc;
  try {
    try {
      doc = await pdfjs.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        worker,
        isEvalSupported: false,
        enableXfa: false,
        disableAutoFetch: true,
        disableStream: true,
        disableRange: true,
      }).promise;
    } catch (err) {
      if (err?.name === "PasswordException") {
        throw new Error(`\u201c${file.name}\u201d is locked with a password. Open it yourself and take a photo or a screenshot of each page instead.`);
      }
      throw new Error(`\u201c${file.name}\u201d could not be opened as a PDF. Take photos of the pages instead.`);
    }
    const total = doc.numPages;
    const pages = [];
    for (let n = 1; n <= Math.min(total, maxPages); n += 1) {
      // eslint-disable-next-line no-await-in-loop
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      // As many pixels as a photo is shrunk to: small print stays readable.
      const viewport = page.getViewport({ scale: MAX_SIDE / Math.max(size.width, size.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // eslint-disable-next-line no-await-in-loop
      await page.render({ canvasContext: ctx, viewport }).promise;
      // eslint-disable-next-line no-await-in-loop
      const blob = await toBlob(canvas);
      if (!blob) throw new Error(`Page ${n} of \u201c${file.name}\u201d could not be drawn. Take a photo of it instead.`);
      // eslint-disable-next-line no-await-in-loop
      pages.push(await shrinkImage(new File([blob], `page-${n}.jpg`, { type: "image/jpeg" })));
      page.cleanup();
    }
    return { pages, total };
  } finally {
    try {
      await doc?.destroy();
    } catch {
      // already gone
    }
    worker.destroy();
    port.terminate?.();
  }
}
