/**
 * The pages of a PDF as pictures, drawn on this device (Deaf-first WP14).
 *
 * Nothing is sent anywhere by this file: the PDF is opened in the browser by pdf.js (Mozilla,
 * Apache-2.0, loaded only when a PDF is chosen) and each page is drawn and saved as a JPEG, the
 * same kind of picture a photo becomes. The pictures are what the person later chooses to send.
 *
 * pdf.js is pinned to 6.5.438 (package.json), its "legacy" build. How it is held:
 *   - the file is handed over as bytes (`data`), never as an address: nothing is fetched to open
 *     it, and nothing a file points to is fetched (`disableAutoFetch`, `disableStream`,
 *     `disableRange`);
 *   - forms that run code are off (`enableXfa: false`); a PDF's own scripts are never run: that
 *     takes pdf.js's viewer and its script sandbox, and neither is part of this app (the
 *     sandbox's files are not shipped: see pdfjsDecoders in vite.config.js);
 *   - drawing happens on this page's own canvas (`disableWorkerRendering`);
 *   - the only requests pdf.js makes are for its own two image decoders (scans kept as JBIG2 or
 *     JPEG 2000 pictures), from this site's own files under PDF_DECODERS_PATH. They are part of
 *     the same pinned package and are copied into the build by vite.config.js; pdf.js 4 carried
 *     them inside its one file. This page asks for them (`useWorkerFetch: false`), which also
 *     leaves pdf.js's colour-profile module unused and unshipped, as before. No font or
 *     character map files are shipped. A font that is not in the PDF is drawn with one of the
 *     device, except where pdf.js needs a character map for it (many Chinese, Japanese and Korean
 *     PDFs without their fonts): pdf.js then leaves that text out and goes on.
 *   - a page pdf.js had to leave something out of is not handed over as a finished page: see
 *     somethingLeftOut below (REVIEW-R68, R68-W4).
 *   (pdf.js 4 had `isEvalSupported: false` here. From version 5 pdf.js builds no code from a
 *   file at all, and the setting is gone.)
 *
 * Which browsers: the legacy build is made for Chrome 125, Safari 18 and Firefox ESR or later
 * (pdf.js's own list). An older browser gets a sentence that says so and what to do instead;
 * photos of the pages work everywhere. A page is a picture of what the PDF shows: text that is
 * in the file but not shown is not in it.
 */
import shrinkImage, { MAX_SIDE } from "./shrinkImage";

/** Whether this build can open PDFs. One place to say no, should the library ever be left out. */
export const PDF_PAGES = true;

/** Larger files are refused before they are opened: a phone runs out of memory on them. */
export const MAX_PDF_BYTES = 20 * 1024 * 1024;

/** Where this site keeps pdf.js's image decoders (vite.config.js puts them there). */
export const PDF_DECODERS_PATH = "pdfjs-decoders/";

export function isPdf(file) {
  return Boolean(file) && (file.type === "application/pdf" || /\.pdf$/i.test(file.name || ""));
}

/**
 * Can pdf.js 6 run in this browser? It calls these without bringing them along; a browser that
 * lacks one (Safari before 17.4, for one) would stop part-way with no word to the person. This
 * is a floor, not a promise: pdf.js names Safari 18 as the oldest it is made for, and a browser
 * between the two is told when opening fails (below).
 */
export function pdfOpensHere(scope = globalThis) {
  return (
    typeof scope.Worker === "function" &&
    typeof scope.Promise?.withResolvers === "function" &&
    typeof scope.ArrayBuffer?.prototype?.transferToFixedLength === "function"
  );
}

async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    // Built by Vite into an ordinary script of this site (no file is fetched from elsewhere).
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker"),
  ]);
  return {
    pdfjs,
    makeWorker: () => new worker.default(),
    decodersUrl: new URL(`${import.meta.env.BASE_URL}${PDF_DECODERS_PATH}`, document.baseURI).href,
  };
}

function toBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
}

/**
 * Did pdf.js have to leave a picture or some text out of this page? It draws the rest and reports
 * nothing: a scan it cannot decode is an empty page, and text in a font it cannot use is missing.
 * What it could not read is in the page's own lists all the same: nothing (null) for a picture,
 * the error in words for a font. Read after the page is drawn and before it is cleaned up.
 *
 * Not seen by this: a damaged fax picture (JBIG2 or CCITT) that decodes into something wrong or
 * empty, and a picture the page names that is not in the file. pdf.js gives no sign of either.
 */
export function somethingLeftOut(page) {
  const failed = (list) => [...(list || [])].some(([, data]) => data === null || typeof data === "string" || data instanceof Error);
  return failed(page.objs) || failed(page.commonObjs);
}

const TOO_OLD = "PDFs cannot be opened in this browser: it is too old for that. Take photos of the pages instead, or use a newer browser.";

/**
 * { pages, total }: the first `maxPages` pages as JPEG files small enough to send, and how many
 * pages the PDF has. Throws with a sentence a person can act on.
 */
export async function pdfToPages(file, { maxPages, load = loadPdfjs, opensHere = pdfOpensHere } = {}) {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error(`\u201c${file.name}\u201d is too large to open here (20 MB at most). Take photos of the pages instead.`);
  }
  if (!opensHere()) throw new Error(TOO_OLD);
  let lib;
  try {
    lib = await load();
  } catch {
    throw new Error("The part of the app that opens PDFs could not be loaded. Check your connection, or take photos of the pages instead.");
  }
  const { pdfjs, makeWorker, decodersUrl } = lib;
  const port = makeWorker();
  // The part of pdf.js that reads the file runs beside the page. If it stops (a browser that
  // cannot run it), nothing would ever come back: this turns that into an answer.
  const stopped = new Promise((resolve, reject) => {
    port.addEventListener?.("error", (event) => reject(Object.assign(new Error(event?.message || "stopped"), { name: "PdfWorkerStopped" })));
  });
  stopped.catch(() => {});
  const unlessStopped = (work) => Promise.race([work, stopped]);
  const worker = new pdfjs.PDFWorker({ port });
  let task;
  try {
    let doc;
    try {
      task = pdfjs.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        worker,
        enableXfa: false,
        disableAutoFetch: true,
        disableStream: true,
        disableRange: true,
        disableWorkerRendering: true,
        // pdf.js's own image decoders, from this site; asked for by this page, not the worker
        wasmUrl: decodersUrl,
        useWorkerFetch: false,
      });
      doc = await unlessStopped(task.promise);
    } catch (err) {
      if (err?.name === "PasswordException") {
        throw new Error(`\u201c${file.name}\u201d is locked with a password. Open it yourself and take a photo or a screenshot of each page instead.`);
      }
      if (err?.name === "PdfWorkerStopped") throw new Error(TOO_OLD);
      throw new Error(`\u201c${file.name}\u201d could not be opened as a PDF. Take photos of the pages instead.`);
    }
    const total = doc.numPages;
    const pages = [];
    for (let n = 1; n <= Math.min(total, maxPages); n += 1) {
      let blob = null;
      let partly = false;
      try {
        // eslint-disable-next-line no-await-in-loop
        const page = await unlessStopped(doc.getPage(n));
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
        await unlessStopped(page.render({ canvasContext: ctx, canvas, viewport }).promise);
        partly = somethingLeftOut(page);
        // eslint-disable-next-line no-await-in-loop
        if (!partly) blob = await toBlob(canvas);
        page.cleanup();
      } catch {
        blob = null;
      }
      if (partly) {
        throw new Error(
          `Part of page ${n} of \u201c${file.name}\u201d could not be drawn here, so words or pictures would be missing. Open the PDF in another app and take a photo or a screenshot of each page instead.`
        );
      }
      if (!blob) throw new Error(`Page ${n} of \u201c${file.name}\u201d could not be drawn. Take a photo of it instead.`);
      // eslint-disable-next-line no-await-in-loop
      pages.push(await shrinkImage(new File([blob], `page-${n}.jpg`, { type: "image/jpeg" })));
    }
    return { pages, total };
  } finally {
    try {
      // pdf.js 6: the document is closed through the task that opened it
      await task?.destroy();
    } catch {
      // already gone
    }
    worker.destroy();
    port.terminate?.();
  }
}
