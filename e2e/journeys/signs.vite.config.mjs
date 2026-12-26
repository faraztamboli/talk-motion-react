/* eslint-env node */
// The app as it is built for everyone, with two files exchanged for stand-ins: the hand tracker
// and the program that runs the sign model (e2e/journeys/signs/). Both are fetched from other
// sites by the real app, and a test cannot make real signs in front of a camera. Only journey E
// uses this build. The build stops if either file has moved, so that the journey can never run on
// the real ones and look as if it had.
import path from "node:path";
import { fileURLToPath } from "node:url";
import app from "../../vite.config.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, "..", "..", "src");
const same = (file) => path.resolve(file).replace(/\\/g, "/").toLowerCase();
const STAND_INS = new Map([
  [same(path.join(SRC, "features", "landmarks", "engine.js")), path.join(HERE, "signs", "engine.js")],
  [same(path.join(SRC, "features", "signInput", "fingerspell", "onnxModel.js")), path.join(HERE, "signs", "model.js")],
]);

function standIns() {
  const used = new Set();
  return {
    name: "tm-e2e-sign-stand-ins",
    enforce: "pre",
    async resolveId(source, importer) {
      if (!importer || !/(engine|onnxModel)(\.js)?$/.test(source)) return null;
      const real = await this.resolve(source, importer, { skipSelf: true });
      const instead = real && STAND_INS.get(same(real.id));
      if (!instead) return null;
      used.add(instead);
      return instead;
    },
    buildEnd(error) {
      if (!error && used.size !== STAND_INS.size) this.error(`only ${used.size} of ${STAND_INS.size} files were exchanged for stand-ins`);
    },
  };
}

export default (env) => {
  const config = app(env);
  return { ...config, plugins: [standIns(), ...config.plugins] };
};
