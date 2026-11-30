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

function lse(a, b) {
  if (a === -Infinity) return b;
  if (b === -Infinity) return a;
  const m = Math.max(a, b);
  return m + Math.log(Math.exp(a - m) + Math.exp(b - m));
}

/**
 * CTC prefix beam search with an optional character language model, step for step the same as
 * beam_decode in server/sign_models/fingerspelling/ctc.py (the parity fixture checks the text).
 * A prefix scores log P_ctc + alpha * log P_lm + beta * length. Per frame only the top_k labels
 * whose log-probability is above `prune` can extend a prefix.
 *
 * settings: { beam, alpha, beta, prune, top_k }; lm: a CharNgram or null. Returns the text.
 */
export function beamDecode(logProbs, frames, labels, settings, lm = null, blank = 0) {
  const v = labels.length;
  if (!frames) return "";
  const { beam = 8, alpha = 0.5, beta = 1, prune = -8, top_k: topK = 6 } = settings || {};
  const index = new Map(labels.map((label, i) => [label, i]));
  let beams = new Map([["", [0, -Infinity]]]); // prefix -> [log P(ends in blank), log P(ends in a char)]
  const lmScore = new Map([["", 0]]);
  const score = (prefix, table) => {
    const [pb, pnb] = table.get(prefix);
    return lse(pb, pnb) + alpha * lmScore.get(prefix) + beta * prefix.length;
  };
  const order = Array.from({ length: v }, (_, k) => k);

  for (let t = 0; t < frames; t++) {
    const lp = (k) => logProbs[t * v + k];
    const top = order.slice().sort((a, b) => lp(b) - lp(a)).slice(0, topK);
    const cands = top.filter((c) => c !== blank && lp(c) > prune);
    const next = new Map();
    const slot = (prefix) => {
      let s = next.get(prefix);
      if (!s) {
        s = [-Infinity, -Infinity];
        next.set(prefix, s);
      }
      return s;
    };
    for (const [prefix, [pb, pnb]] of beams) {
      const total = lse(pb, pnb);
      const same = slot(prefix);
      same[0] = lse(same[0], total + lp(blank));
      const last = prefix ? prefix[prefix.length - 1] : null;
      if (last !== null) same[1] = lse(same[1], pnb + lp(index.get(last)));
      for (const c of cands) {
        const ch = labels[c];
        const extended = prefix + ch;
        if (!lmScore.has(extended)) lmScore.set(extended, lmScore.get(prefix) + (lm ? lm.logprob(prefix, ch) : 0));
        const ext = slot(extended);
        // a repeated character needs a blank between, so only the blank-ending path extends
        ext[1] = lse(ext[1], (ch === last ? pb : total) + lp(c));
      }
    }
    const ranked = Array.from(next.keys()).map((prefix) => [prefix, score(prefix, next)]);
    ranked.sort((a, b) => b[1] - a[1]); // stable, like Python's sorted(..., reverse=True)
    beams = new Map(ranked.slice(0, beam).map(([prefix]) => [prefix, next.get(prefix)]));
  }
  let best = "";
  let bestScore = -Infinity;
  for (const prefix of beams.keys()) {
    const s = score(prefix, beams);
    if (s > bestScore) {
      bestScore = s;
      best = prefix;
    }
  }
  return best;
}
