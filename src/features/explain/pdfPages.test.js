/**
 * A PDF's pages as pictures (Deaf-first WP14). pdf.js itself is not loaded here: a stand-in with
 * the same calls is handed in, so what this file asks of it is what is tested. That a real PDF
 * is drawn by the real library in a real browser is journey F (e2e/journeys/journey-f.mjs).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PDF_BYTES, isPdf, pdfToPages } from "./pdfPages";

vi.mock("./shrinkImage", async (importOriginal) => ({ ...(await importOriginal()), default: vi.fn(async (file) => file) }));

const Q = (s) => `\u201c${s}\u201d`;
const pdfFile = (name = "letter.pdf", size = 4) => {
  const file = new File(["%PDF"], name, { type: "application/pdf" });
  Object.defineProperty(file, "size", { value: size });
  file.arrayBuffer = async () => new Uint8Array([37, 80, 68, 70]).buffer;
  return file;
};

function standIn({ numPages = 3, open = null } = {}) {
  const calls = { getDocument: [], viewports: [], rendered: [], cleaned: 0, destroyed: 0, workerDestroyed: 0, terminated: 0, ports: [] };
  const doc = {
    numPages,
    getPage: async (n) => ({
      getViewport: ({ scale }) => {
        calls.viewports.push(scale);
        return { width: 612 * scale, height: 792 * scale };
      },
      render: (args) => {
        calls.rendered.push({ n, width: args.viewport.width, hasCanvas: Boolean(args.canvasContext) });
        return { promise: Promise.resolve() };
      },
      cleanup: () => {
        calls.cleaned += 1;
      },
    }),
    destroy: async () => {
      calls.destroyed += 1;
    },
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
      return { promise: open ? Promise.reject(open) : Promise.resolve(doc) };
    },
  };
  const load = vi.fn(async () => ({
    pdfjs,
    makeWorker: () => ({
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
    HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, fillStyle: "" });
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
    const { pages, total } = await pdfToPages(pdfFile(), { maxPages: 2, load });
    expect(total).toBe(9);
    expect(pages.map((p) => [p.name, p.type])).toEqual([["page-1.jpg", "image/jpeg"], ["page-2.jpg", "image/jpeg"]]);
    expect(calls.rendered.map((r) => r.n)).toEqual([1, 2]);
    expect(calls.rendered.every((r) => r.hasCanvas && Math.round(r.width) === Math.round((612 * 1600) / 792))).toBe(true);
    expect(drawn).toEqual(["1236x1600", "1236x1600"]);
    expect(calls.cleaned).toBe(2);
  });

  it("a short PDF is drawn whole", async () => {
    const { load, calls } = standIn({ numPages: 1 });
    const { pages, total } = await pdfToPages(pdfFile(), { maxPages: 6, load });
    expect([pages.length, total]).toEqual([1, 1]);
    expect(calls.rendered).toHaveLength(1);
  });

  it("opens the file without letting it build code, run forms or fetch anything, and tidies up after", async () => {
    const { load, calls } = standIn();
    await pdfToPages(pdfFile(), { maxPages: 6, load });
    expect(calls.getDocument).toHaveLength(1);
    const options = calls.getDocument[0];
    expect(options).toMatchObject({ isEvalSupported: false, enableXfa: false, disableAutoFetch: true, disableStream: true, disableRange: true });
    expect(options.data).toBeInstanceOf(Uint8Array);
    expect(options.url).toBeUndefined();
    expect(options.cMapUrl).toBeUndefined();
    expect(options.standardFontDataUrl).toBeUndefined();
    expect([calls.destroyed, calls.workerDestroyed, calls.terminated]).toEqual([1, 1, 1]);
  });

  it("a file that is too large is refused before anything is loaded", async () => {
    const { load } = standIn();
    await expect(pdfToPages(pdfFile("big.pdf", MAX_PDF_BYTES + 1), { maxPages: 6, load })).rejects.toThrow(
      `${Q("big.pdf")} is too large to open here (20 MB at most). Take photos of the pages instead.`
    );
    expect(load).not.toHaveBeenCalled();
  });

  it("a locked PDF, a broken one, and a library that cannot be loaded each get a sentence to act on", async () => {
    const locked = standIn({ open: Object.assign(new Error("No password given"), { name: "PasswordException" }) });
    await expect(pdfToPages(pdfFile("locked.pdf"), { maxPages: 6, load: locked.load })).rejects.toThrow(
      `${Q("locked.pdf")} is locked with a password. Open it yourself and take a photo or a screenshot of each page instead.`
    );
    expect([locked.calls.workerDestroyed, locked.calls.terminated]).toEqual([1, 1]);
    const broken = standIn({ open: Object.assign(new Error("Invalid PDF structure."), { name: "InvalidPDFException" }) });
    await expect(pdfToPages(pdfFile("broken.pdf"), { maxPages: 6, load: broken.load })).rejects.toThrow(
      `${Q("broken.pdf")} could not be opened as a PDF. Take photos of the pages instead.`
    );
    const offline = vi.fn(async () => {
      throw new Error("Failed to fetch dynamically imported module");
    });
    await expect(pdfToPages(pdfFile(), { maxPages: 6, load: offline })).rejects.toThrow(/^The part of the app that opens PDFs could not be loaded\./);
  });
});
