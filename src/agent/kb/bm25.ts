/**
 * BM25 (Okapi), matching rank_bm25's BM25Okapi: k1 = 1.5, b = 0.75, and negative idf values floored
 * to epsilon * average idf. Small and deterministic, which is all a 32-product catalogue or one
 * tender's chunks need.
 */
export class BM25 {
  private docFreqs: Map<string, number>[] = [];
  private docLens: number[] = [];
  private avgdl = 0;
  private idf = new Map<string, number>();

  constructor(corpus: string[][], private k1 = 1.5, private b = 0.75, epsilon = 0.25) {
    const nd = new Map<string, number>();
    let total = 0;
    for (const doc of corpus) {
      const freqs = new Map<string, number>();
      for (const w of doc) freqs.set(w, (freqs.get(w) ?? 0) + 1);
      this.docFreqs.push(freqs);
      this.docLens.push(doc.length);
      total += doc.length;
      for (const w of freqs.keys()) nd.set(w, (nd.get(w) ?? 0) + 1);
    }
    const n = corpus.length || 1;
    this.avgdl = total / n;
    let idfSum = 0;
    const negative: string[] = [];
    for (const [w, f] of nd) {
      const v = Math.log(n - f + 0.5) - Math.log(f + 0.5);
      this.idf.set(w, v);
      idfSum += v;
      if (v < 0) negative.push(w);
    }
    const eps = epsilon * (idfSum / (this.idf.size || 1));
    for (const w of negative) this.idf.set(w, eps);
  }

  scores(query: string[]): number[] {
    return this.docFreqs.map((freqs, i) => {
      let s = 0;
      const dl = this.docLens[i];
      for (const q of query) {
        const f = freqs.get(q) ?? 0;
        if (!f) continue;
        s += (this.idf.get(q) ?? 0) * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * dl) / (this.avgdl || 1))));
      }
      return s;
    });
  }
}

export const tokenize = (text: string) => (text ?? "").toLowerCase().match(/[a-z0-9\u0900-\u097f]+/g) ?? [];
