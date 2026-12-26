import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { OFFLINE_FILES_NAME, offlineFileList, onlyWritten, withHashes } from "./src/features/offline/fileList.js";

// Build from the project's real path. When it's opened through a junction or symlink
// (C:\Users\faruk -> D:\Users\faruk), Vite resolves modules to their real path but
// keeps the linked root; on Windows those are different drives, so the HTML plugin
// can't make index.html relative and the build fails with "The fileName or name
// properties of emitted files must be ... neither absolute nor relative paths".
const root = fs.realpathSync.native(path.dirname(fileURLToPath(import.meta.url)));

// pdf.js (Understand a document) keeps its two image decoders, for scans stored as JBIG2 or
// JPEG 2000 pictures, in files beside its code. They are copied from the pinned package into the
// build under pdfjs-decoders/ and served from there in dev, so they come from this site and from
// nowhere else. This list is all that is copied: each decoder, its plain-JavaScript stand-in for
// a browser that cannot run the first, and their licences. pdf.js's script sandbox
// (quickjs-eval.*) is in the same folder of the package and must never be added: a PDF's own
// scripts are not run in this app.
export const PDF_DECODER_FILES = [
  "jbig2.wasm",
  "jbig2_nowasm_fallback.js",
  "openjpeg.wasm",
  "openjpeg_nowasm_fallback.js",
  "LICENSE_JBIG2",
  "LICENSE_PDFJS_JBIG2",
  "LICENSE_OPENJPEG",
  "LICENSE_PDFJS_OPENJPEG",
];
const PDF_DECODERS_PATH = "pdfjs-decoders/"; // the same words as in src/features/explain/pdfPages.js

function pdfjsDecoders() {
  const from = path.join(root, "node_modules", "pdfjs-dist", "wasm");
  const kind = (name) => (name.endsWith(".wasm") ? "application/wasm" : name.endsWith(".js") ? "text/javascript" : "text/plain; charset=utf-8");
  return {
    name: "tm-pdfjs-decoders",
    generateBundle() {
      // a missing file stops the build here, with its name
      for (const name of PDF_DECODER_FILES) {
        this.emitFile({ type: "asset", fileName: `${PDF_DECODERS_PATH}${name}`, source: fs.readFileSync(path.join(from, name)) });
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const asked = (req.url || "").split("?")[0];
        const at = asked.indexOf(`/${PDF_DECODERS_PATH}`);
        const name = at < 0 ? null : asked.slice(at + PDF_DECODERS_PATH.length + 1);
        if (!name || !PDF_DECODER_FILES.includes(name)) return next();
        res.setHeader("Content-Type", kind(name));
        return res.end(fs.readFileSync(path.join(from, name)));
      });
    },
  };
}

/**
 * Deaf-first WP15: writes offline-files.json next to index.html, the list of the build's own
 * files that the service worker (public/sw.js) keeps for opening without a connection. Worked
 * out while the build still knows which styles belong to which file, written when the build
 * knows which files it kept (src/features/offline/fileList.js).
 */
function offlineFilesPlugin() {
  let list = null;
  return {
    name: "tm-offline-files",
    apply: "build",
    generateBundle(_options, bundle) {
      list = offlineFileList(bundle);
    },
    writeBundle(options, bundle) {
      if (!list || !options.dir) return;
      // of the files as they are on the disk, which is what the web server will send
      const sha256Of = (file) => createHash("sha256").update(fs.readFileSync(path.join(options.dir, file))).digest("hex");
      fs.writeFileSync(path.join(options.dir, OFFLINE_FILES_NAME), `${JSON.stringify(withHashes(onlyWritten(list, bundle), sha256Of), null, 1)}\n`);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, "");
  // Dev only: proxy the TalkMotion 2.0 API (server/api, `uvicorn app.main:app`) so the app
  // can call relative /api/v1 and /ws URLs. Production sets VITE_API_BASE_URL instead.
  const apiTarget = env.VITE_API_PROXY_TARGET || "http://localhost:8000";

  return {
    root,
    // Fast Refresh needs a browser preamble; vitest renders without one.
    plugins: [react({ fastRefresh: !process.env.VITEST }), pdfjsDecoders(), offlineFilesPlugin()],
    // The app's one worker is pdf.js's (src/features/explain/pdfPages.js). It is built as a
    // module, the form pdf.js itself starts it in: built the older way, the worker's image
    // decoders asked for `document`, which a worker does not have, and a scan kept as JPEG 2000
    // or JBIG2 came out as a blank page (journey F, "scan"). Every browser that pdf.js 6 runs in
    // has module workers.
    worker: { format: "es" },
    server: {
      proxy: {
        "/api": { target: apiTarget, changeOrigin: true },
        "/ws": { target: apiTarget.replace(/^http/, "ws"), ws: true, changeOrigin: true },
      },
    },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: "./src/test/setup.js",
      include: ["src/**/*.test.{js,jsx}"],
      // On small CI machines the signBoard, designer and account suites time out when every
      // file runs at once (they pass alone), so CI runs two files at a time.
      ...(process.env.CI ? { maxThreads: 2, minThreads: 1 } : {}),
    },
    //  build: {
    //    rollupOptions: {
    //      output: {
    //        manualChunks(id) {
    //          if (id.includes("node_modules")) {
    //            return id
    //              .toString()
    //              .split("node_modules/")[1]
    //              .split("/")[0]
    //              .toString();
    //          }
    //        },
    //      },
    //    },
    //  },
  };
});
