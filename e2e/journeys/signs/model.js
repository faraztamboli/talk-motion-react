// Stands in for src/features/signInput/fingerspell/onnxModel.js: a model that answers what world.js
// was given. It says nothing about how well the real model recognises signs; that is measured in
// server/sign_models/isolated/evaluate.py of alpharithmic/talkmotion.
import world from "./world.js";

export function loadModel(entry) {
  const labels = entry.labels || [];
  return Promise.resolve({
    entry,
    beam: null,
    lm: null,
    async run(_features, frames) {
      const answer = world.answers.shift() ?? [];
      world.asked += 1;
      if (world.hold) await new Promise((done) => setTimeout(done, world.hold));
      if (answer === "fails") throw new Error("the stand-in was told to fail");
      const output = new Float32Array(labels.length);
      for (const [word, sure] of answer) {
        const at = labels.indexOf(word);
        if (at < 0) throw new Error(`the stand-in model does not know "${word}"`);
        output[at] = sure;
      }
      return { logProbs: output, output, frames };
    },
  });
}
