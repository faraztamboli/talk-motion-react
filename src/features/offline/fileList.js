/**
 * Which of the build's files the service worker keeps on the device (Deaf-first WP15), worked out
 * from the build itself so the list cannot go stale: the app's start (what index.html loads and
 * everything that loads with it), and the pages that must open with no connection, each with
 * everything it loads, also what it loads later (a QR code drawn on demand, for example).
 *
 * Plain JavaScript with no imports: vite.config.js runs it at build time, and the unit tests run
 * it on a made-up build.
 *
 */
export const OFFLINE_PAGES = ["features/showText/ShowTextPage.jsx", "features/speakingForMe/PhrasesPage.jsx", "features/pass/PassPage.jsx"];
export const OFFLINE_FILES_NAME = "offline-files.json";

const slashes = (value) => String(value || "").replace(/\\/g, "/");

/**
 * @param {Record<string, object>} bundle  Rollup's output bundle (fileName -> chunk or asset)
 * @param {string[]} pages  source files of the pages, as the end of their path ("showText/ShowTextPage.jsx")
 * @returns {{version: 2, entry: string[], files: string[]}} paths as the browser asks for them
 */
export function offlineFileList(bundle, pages = OFFLINE_PAGES) {
  const chunks = Object.values(bundle).filter((item) => item && item.type === "chunk");
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const entries = chunks.filter((chunk) => chunk.isEntry);
  if (!entries.length) throw new Error("offline file list: the build has no start file");

  const pageChunks = pages.map((page) => {
    const found = chunks.filter((chunk) => slashes(chunk.facadeModuleId).endsWith(`/${page}`));
    if (found.length !== 1) {
      // A renamed or merged page must fail the build, not quietly stop opening without a connection.
      throw new Error(`offline file list: ${found.length} files for the page ${page}, expected 1`);
    }
    return found[0];
  });

  const files = new Set();
  const add = (chunk) => {
    files.add(chunk.fileName);
    const meta = chunk.viteMetadata || {};
    [...(meta.importedCss || []), ...(meta.importedAssets || [])].forEach((name) => files.add(name));
  };
  // The app's start: the start files and everything that loads with them.
  const start = new Set();
  const takeStart = (chunk) => {
    if (!chunk || start.has(chunk.fileName)) return;
    start.add(chunk.fileName);
    add(chunk);
    (chunk.imports || []).forEach((name) => takeStart(byName.get(name)));
  };
  entries.forEach(takeStart);
  // A page: what loads with it, and what it loads later (that belongs to the page). What the
  // app's start loads later is every other page of the app, so the walk stops at the start.
  const seen = new Set();
  const takePage = (chunk) => {
    if (!chunk || seen.has(chunk.fileName) || start.has(chunk.fileName)) return;
    seen.add(chunk.fileName);
    add(chunk);
    [...(chunk.imports || []), ...(chunk.dynamicImports || [])].forEach((name) => takePage(byName.get(name)));
  };
  pageChunks.forEach(takePage);

  const path = (name) => `/${slashes(name).replace(/^\/+/, "")}`;
  return {
    version: 2,
    entry: entries.map((chunk) => path(chunk.fileName)).sort(),
    files: [...files].map(path).sort(),
  };
}

/**
 * The list with only the files the build really wrote. Vite drops some files after the list is
 * worked out (a file that held nothing but styles: its styles are a file of their own, which
 * stays on the list). A start file that was not written is a broken build.
 */
export function onlyWritten(list, bundle) {
  const written = (path) => Object.prototype.hasOwnProperty.call(bundle, path.replace(/^\/+/, ""));
  const missing = list.entry.filter((path) => !written(path));
  if (missing.length) throw new Error(`offline file list: start file not written: ${missing.join(", ")}`);
  return { ...list, files: list.files.filter(written) };
}

/**
 * The list with the SHA-256 (hex) of each file as it was written: the worker keeps a file only
 * when it is that file (public/sw.js). `sha256Of(path)` is given by the build.
 */
export function withHashes(list, sha256Of) {
  return { ...list, sha256: Object.fromEntries(list.files.map((path) => [path, sha256Of(path)])) };
}
