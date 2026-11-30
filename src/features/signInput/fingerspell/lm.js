/**
 * Character n-gram language model (Witten-Bell), the same scoring as
 * server/sign_models/fingerspelling/lm.py. The JSON holds counts per context:
 * { kind: "char_ngram_wb", order, start: "^", chars, counts: { context: { char: count } } }.
 *
 * P(c | h) = (C(h, c) + T(h) * P(c | h minus its first char)) / (C(h) + T(h)), backing off to
 * uniform over `chars`. T(h) is how many different characters followed h.
 */
export class CharNgram {
  constructor(json) {
    if (json?.kind !== "char_ngram_wb") throw new Error("not a char_ngram_wb language model");
    this.order = json.order;
    this.start = json.start || "^";
    this.counts = json.counts;
    this.uniform = 1 / json.chars.length;
    this.totals = new Map();
    for (const [h, cs] of Object.entries(this.counts)) {
      const values = Object.values(cs);
      this.totals.set(h, [values.reduce((a, b) => a + b, 0), values.length]);
    }
    this.cache = new Map();
  }

  prob(history, c) {
    const pad = this.start.repeat(Math.max(0, this.order - 1));
    const h = this.order > 1 ? (pad + history).slice(-(this.order - 1)) : "";
    const key = `${h}\u0000${c}`;
    let p = this.cache.get(key);
    if (p === undefined) {
      p = this.probOf(h, c);
      if (this.cache.size < 200000) this.cache.set(key, p);
    }
    return p;
  }

  probOf(h, c) {
    const lower = h ? this.probOf(h.slice(1), c) : this.uniform;
    const stats = this.totals.get(h);
    if (!stats) return lower;
    const [total, types] = stats;
    return ((this.counts[h][c] || 0) + types * lower) / (total + types);
  }

  logprob(history, c) {
    return Math.log(this.prob(history, c));
  }
}
