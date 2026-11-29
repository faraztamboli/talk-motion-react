/**
 * Loads a registry model (GET /api/v1/sign/models) into ONNX Runtime Web and runs it.
 *
 * ONNX Runtime Web is loaded from the CDN, script and WebAssembly at one pinned version, only when
 * a model is first used. It is not bundled: it uses BigInt literals the app's browser targets
 * (Safari 13) can't parse, and it is only needed by people who spell. Same rule as the MediaPipe
 * engine. The model file is checked against the registry's sha256 before it is used.
 */
import { FEATURES, MAX_FRAMES, resample } from "./features";

const ORT_VERSION = "1.31.1";
export const ORT_WASM_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
export const ORT_MODULE_URL = `${ORT_WASM_BASE}ort.wasm.min.mjs`;

const cache = new Map(); // sha256 -> Promise<model>

async function sha256Hex(buffer) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function create(entry, { importOrt, fetchImpl, digest }) {
  const ort = await importOrt();
  ort.env.wasm.wasmPaths = ORT_WASM_BASE;
  // Threads need a cross-origin-isolated page; without it ORT would warn and fall back anyway.
  ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(4, globalThis.navigator?.hardwareConcurrency || 1) : 1;
  const res = await fetchImpl(entry.url);
  if (!res.ok) throw new Error(`model download failed (${res.status})`);
  const bytes = await res.arrayBuffer();
  if (entry.sha256 && (await digest(bytes)) !== entry.sha256) throw new Error("model file does not match its checksum");
  const session = await ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ["wasm"] });
  const inputName = entry.input?.name || "features";
  const outputName = entry.output?.name || "log_probs";
  const maxFrames = entry.input?.max_frames || MAX_FRAMES;

  return {
    entry,
    /** features: Float32Array frames x FEATURES. Resolves { logProbs, frames }. */
    async run(features, frames) {
      let feats = features;
      let n = frames;
      if (n > maxFrames) {
        feats = resample(features, frames, maxFrames);
        n = maxFrames;
      }
      const input = new ort.Tensor("float32", feats, [1, n, FEATURES]);
      const out = await session.run({ [inputName]: input });
      return { logProbs: out[outputName].data, frames: n };
    },
  };
}

export function loadModel(entry, deps = {}) {
  const key = entry.sha256 || entry.url;
  if (!cache.has(key)) {
    const promise = create(entry, {
      importOrt: deps.importOrt || (() => import(/* @vite-ignore */ ORT_MODULE_URL)),
      fetchImpl: deps.fetchImpl || ((url) => globalThis.fetch(url)),
      digest: deps.digest || sha256Hex,
    }).catch((err) => {
      cache.delete(key);
      throw err;
    });
    cache.set(key, promise);
  }
  return cache.get(key);
}

export function clearModelCacheForTests() {
  cache.clear();
}
