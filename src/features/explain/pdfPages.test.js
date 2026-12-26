/**
 * A PDF's pages as pictures (Deaf-first WP14). pdf.js itself is not loaded here: a stand-in with
 * the same calls is handed in, so what this file asks of it is what is tested. That a real PDF
 * is drawn by the real library in a real browser is journey F (e2e/journeys/journey-f.mjs).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PDF_BYTES, PDF_DECODERS_PATH, isPdf, pdfOpensHere, pdfToPages, somethingLeftOut } from "./pdfPages";

vi.mock("./shrinkImage", async (importOriginal) => ({ ...(await importOriginal()), default: vi.fn(async (file) => file) }));

const Q = (s) => `\u201c${s}\u201d`;
const pdfFile = (name = "letter.pdf", size = 4) => {
  const file = new File(["%PDF"], name, { type: "application/pdf" });
  Object.defineProperty(file, "size", { value: size });
  file.arrayBuffer = async () => new Uint8Array([37, 80, 68, 70]).buffer;
  return file;
};

const DECODERS = `https://app.example/${PDF_DECODERS_PATH}`;
const yes = () => true;

// The calls of pdf.js 6: the document is closed through the task that opened it (a document has
// no destroy() of its own any more).
// `objs` and `commonObjs`: what a page used, by name, as pdf.js 6 lists it (a list of pairs).
function standIn({ numPages = 3, open = null, never = false, page = null, used = null } = {}) {
  const calls = { getDocument: [], viewports: [], rendered: [], cleaned: 0, destroyed: 0, workerDestroyed: 0, terminated: 0, ports: [], stop: null };
  const doc = {
    numPages,
    getPage: async (n) => page?.(n) || ({
      objs: used?.(n)?.objs || [["img_p0_1", { width: 10, height: 10 }]],
      commonObjs: used?.(n)?.commonObjs || [["g_d0_f1", { loadedName: "g_d0_f1" }]],
      getViewport: ({ scale }) => {
        calls.viewports.push(scale);
        return { width: 612 * scale, height: 792 * scale };
      },
      render: (args) => {
        calls.rendered.push({ n, width: args.viewport.width, hasCanvas: Boolean(args.canvasContext) && args.canvas instanceof HTMLCanvasElement });
        return { promise: Promise.resolve() };
      },
      cleanup: () => {
        calls.cleaned += 1;
      },
    }),
  };
  const pdfjs = {
    PDFWorker: class {
      constructor({ port }) {
        calls.ports.push(port);
      }
      destroy() {
        calls.workerDestroyed += 1;
      }
    },
    getDocument: (options) => {
      calls.getDocument.push(options);
      const promise = never ? new Promise(() => {}) : open ? Promise.reject(open) : Promise.resolve(doc);
      return {
        promise,
        destroy: async () => {
          calls.destroyed += 1;
        },
      };
    },
  };
  const load = vi.fn(async () => ({
    pdfjs,
    decodersUrl: DECODERS,
    makeWorker: () => ({
      addEventListener: (type, heard) => {
        if (type === "error") calls.stop = (message) => heard({ message });
      },
      terminate: () => {
        calls.terminated += 1;
      },
    }),
  }));
  return { load, calls };
}

describe("a PDF's pages as pictures", () => {
  let getContext;
  let toBlob;
  let drawn; // the size of each canvas that was saved as a picture
  beforeEach(() => {
    drawn = [];
    getContext = HTMLCanvasElement.prototype.getContext;
    toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.getContext = function context() {
      return { fillRect() {}, fillStyle: "", canvas: this };
    };
    HTMLCanvasElement.prototype.toBlob = function make(done, type) {
      drawn.push(`${this.width}x${this.height}`);
      done(new Blob(["jpeg"], { type }));
    };
  });
  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = getContext;
    HTMLCanvasElement.prototype.toBlob = toBlob;
  });

  it("knows a PDF by its type or its name", () => {
    expect(isPdf(pdfFile())).toBe(true);
    expect(isPdf(new File(["x"], "SCAN.PDF", { type: "" }))).toBe(true);
    expect(isPdf(new File(["x"], "photo.jpg", { type: "image/jpeg" }))).toBe(false);
    expect(isPdf(null)).toBe(false);
  });

  it("draws the first pages there is room for, 1600 px on the long side, and says how many the PDF has", async () => {
    const { load, calls } = standIn({ numPages: 9 });
    const { pages, total } = await pdfToPages(pdfFile(), { maxPages: 2, load, opensHere: yes });
    expect(total).toBe(9);
    expect(pages.map((p) => [p.name, p.type])).toEqual([["page-1.jpg", "image/jpeg"], ["page-2.jpg", "image/jpeg"]]);
    expect(calls.rendered.map((r) => r.n)).toEqual([1, 2]);
    expect(calls.rendered.every((r) => r.hasCanvas && Math.round(r.width) === Math.round((612 * 1600) / 792))).toBe(true);
    expect(drawn).toEqual(["1236x1600", "1236x1600"]);
    expect(calls.cleaned).toBe(2);
  });

  it("a short PDF is drawn whole", async () => {
    const { load, calls } = standIn({ numPages: 1 });
    const { pages, total } = await pdfToPages(pdfFile(), { maxPages: 6, load, opensHere: yes });
    expect([pages.length, total]).toEqual([1, 1]);
    expect(calls.rendered).toHaveLength(1);
  });

  it("opens the file from its bytes, without forms that run code and without fetching anything a file names, and tidies up after", async () => {
    const { load, calls } = standIn();
    await pdfToPages(pdfFile(), { maxPages: 6, load, opensHere: yes });
    expect(calls.getDocument).toHaveLength(1);
    const options = calls.getDocument[0];
    expect(options).toMatchObject({ enableXfa: false, disableAutoFetch: true, disableStream: true, disableRange: true });
    expect(options.data).toBeInstanceOf(Uint8Array);
    // every setting handed over is one of these: nothing else is switched on by this file
    expect(Object.keys(options).sort()).toEqual(
      ["data", "disableAutoFetch", "disableRange", "disableStream", "disableWorkerRendering", "enableXfa", "useWorkerFetch", "wasmUrl", "worker"].sort()
    );
    expect([calls.destroyed, calls.workerDestroyed, calls.terminated]).toEqual([1, 1, 1]);
  });

  it("the only place pdf.js may ask for a file is this site's own folder of its two image decoders", async () => {
    const { load, calls } = standIn();
    await pdfToPages(pdfFile(), { maxPages: 6, load, opensHere: yes });
    const options = calls.getDocument[0];
    expect(options.wasmUrl).toBe(DECODERS);
    expect(options.wasmUrl.endsWith("/")).toBe(true); // pdf.js puts the file name straight after it
    expect(options.useWorkerFetch).toBe(false); // this page asks, not the part that reads the file
    expect(options.disableWorkerRendering).toBe(true); // pages are drawn on this page's canvas
    for (const elsewhere of ["url", "cMapUrl", "standardFontDataUrl", "iccUrl", "docBaseUrl", "httpHeaders", "range"]) {
      expect(options[elsewhere]).toBeUndefined();
    }
  });

  it("says which browsers can open PDFs by what pdf.js 6 calls", () => {
    class W {}
    const modern = { Worker: W, Promise: { withResolvers() {} }, ArrayBuffer: { prototype: { transferToFixedLength() {} } } };
    expect(pdfOpensHere(modern)).toBe(true);
    expect(pdfOpensHere({ ...modern, Promise: {} })).toBe(false); // Safari before 17.4, Chrome before 119
    expect(pdfOpensHere({ ...modern, ArrayBuffer: { prototype: {} } })).toBe(false);
    expect(pdfOpensHere({ ...modern, Worker: undefined })).toBe(false);
    expect(pdfOpensHere({})).toBe(false);
  });

  it("a browser too old for pdf.js is told so before anything is loaded", async () => {
    const { load } = standIn();
    await expect(pdfToPages(pdfFile(), { maxPages: 6, load, opensHere: () => false })).rejects.toThrow(
      "PDFs cannot be opened in this browser: it is too old for that. Take photos of the pages instead, or use a newer browser."
    );
    expect(load).not.toHaveBeenCalled();
  });

  it("when the part that reads the file stops, the person gets a sentence, not an endless wait", async () => {
    const { load, calls } = standIn({ never: true });
    const waiting = pdfToPages(pdfFile(), { maxPages: 6, load, opensHere: yes });
    await vi.waitFor(() => expect(calls.getDocument).toHaveLength(1));
    calls.stop("SyntaxError: unexpected token");
    await expect(waiting).rejects.toThrow(/^PDFs cannot be opened in this browser: it is too old for that\./);
    expect([calls.destroyed, calls.workerDestroyed, calls.terminated]).toEqual([1, 1, 1]);
  });

  it("a page that cannot be drawn is named, and what was opened is closed", async () => {
    const { load, calls } = standIn({
      page: (n) =>
        n === 2
          ? {
              getViewport: ({ scale }) => ({ width: 612 * scale, height: 792 * scale }),
              render: () => ({ promise: Promise.reject(new Error("bad image")) }),
              cleanup() {},
            }
          : null,
    });
    await expect(pdfToPages(pdfFile("scan.pdf"), { maxPages: 6, load, opensHere: yes })).rejects.toThrow(
      `Page 2 of ${Q("scan.pdf")} could not be drawn. Take a photo of it instead.`
    );
    expect(calls.rendered.map((r) => r.n)).toEqual([1]);
    expect([calls.destroyed, calls.workerDestroyed, calls.terminated]).toEqual([1, 1, 1]);
  });

  it("a page with a picture or a font pdf.js could not use is not handed over as a finished page (R68-W4)", async () => {
    // What pdf.js 6.5.438 gives a page, measured with a damaged JPEG 2000 scan, with its decoder
    // files missing, and with Japanese text in a font that is not in the file.
    const unusable = {
      "a scan that cannot be decoded": { objs: [["img_p0_1", null]] },
      "a scan used on several pages": { commonObjs: [["g_d0_img_p0_1", null]] },
      "text in a font that cannot be used": { commonObjs: [["g_d0_f1", { loadedName: "g_d0_f1" }], ["g_d0_f2", "Ensure that the `cMapUrl` API parameter is provided."]] },
      "a font with an error": { commonObjs: [["g_d0_f1", new Error("bad font")]] },
    };
    for (const [what, lists] of Object.entries(unusable)) {
      const { load, calls } = standIn({ used: (n) => (n === 2 ? lists : null) });
      // eslint-disable-next-line no-await-in-loop
      await expect(pdfToPages(pdfFile("scan.pdf"), { maxPages: 6, load, opensHere: yes }), what).rejects.toThrow(
        `Part of page 2 of ${Q("scan.pdf")} could not be drawn here, so words or pictures would be missing. Open the PDF in another app and take a photo or a screenshot of each page instead.`
      );
      expect(calls.rendered.map((r) => r.n), what).toEqual([1, 2]);
      expect([calls.cleaned, calls.destroyed, calls.workerDestroyed, calls.terminated], what).toEqual([2, 1, 1, 1]);
    }
  });

  it("what a page used is no reason to refuse it when nothing failed", () => {
    expect(somethingLeftOut({ objs: [["img_p0_1", { width: 1 }], ["pattern_p0_1", ["Mesh"]]], commonObjs: [["g_d0_f1", { loadedName: "x" }]] })).toBe(false);
    expect(somethingLeftOut({ objs: [], commonObjs: [] })).toBe(false);
    expect(somethingLeftOut({})).toBe(false);
  });

  it("a file that is too large is refused before anything is loaded", async () => {
    const { load } = standIn();
    await expect(pdfToPages(pdfFile("big.pdf", MAX_PDF_BYTES + 1), { maxPages: 6, load, opensHere: yes })).rejects.toThrow(
      `${Q("big.pdf")} is too large to open here (20 MB at most). Take photos of the pages instead.`
    );
    expect(load).not.toHaveBeenCalled();
  });

  it("a locked PDF, a broken one, and a library that cannot be loaded each get a sentence to act on", async () => {
    const locked = standIn({ open: Object.assign(new Error("No password given"), { name: "PasswordException" }) });
    await expect(pdfToPages(pdfFile("locked.pdf"), { maxPages: 6, load: locked.load, opensHere: yes })).rejects.toThrow(
      `${Q("locked.pdf")} is locked with a password. Open it yourself and take a photo or a screenshot of each page instead.`
    );
    expect([locked.calls.destroyed, locked.calls.workerDestroyed, locked.calls.terminated]).toEqual([1, 1, 1]);
    const broken = standIn({ open: Object.assign(new Error("Invalid PDF structure."), { name: "InvalidPDFException" }) });
    await expect(pdfToPages(pdfFile("broken.pdf"), { maxPages: 6, load: broken.load, opensHere: yes })).rejects.toThrow(
      `${Q("broken.pdf")} could not be opened as a PDF. Take photos of the pages instead.`
    );
    const offline = vi.fn(async () => {
      throw new Error("Failed to fetch dynamically imported module");
    });
    await expect(pdfToPages(pdfFile(), { maxPages: 6, load: offline, opensHere: yes })).rejects.toThrow(/^The part of the app that opens PDFs could not be loaded\./);
  });
});
