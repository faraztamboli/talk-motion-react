/**
 * Greedy CTC decoding, the same rule as server/sign_models/fingerspelling/ctc.py: best label per
 * frame, merge repeats, drop blanks. A character's confidence is the mean probability of its best
 * label over the frames that produced it.
 *
 * logProbs: Float32Array of frames x labels.length, row-major.
 * Returns { text, confidences, confidence } (confidence null when nothing was read).
 */
export function greedyDecode(logProbs, frames, labels, blank = 0) {
  const v = labels.length;
  let text = "";
  const confidences = [];
  let prev = blank;
  let run = [];
  const flush = () => {
    if (prev !== blank && run.length) {
      text += labels[prev];
      confidences.push(run.reduce((a, b) => a + b, 0) / run.length);
    }
  };
  for (let t = 0; t < frames; t++) {
    let best = 0;
    let bestValue = -Infinity;
    for (let k = 0; k < v; k++) {
      const value = logProbs[t * v + k];
      if (value > bestValue) {
        bestValue = value;
        best = k;
      }
    }
    if (best !== prev) {
      flush();
      run = [];
    }
    if (best !== blank) run.push(Math.exp(bestValue));
    prev = best;
  }
  flush();
  const confidence = confidences.length ? confidences.reduce((a, b) => a + b, 0) / confidences.length : null;
  return { text, confidences, confidence };
}
