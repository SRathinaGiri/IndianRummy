// net.mjs - a small fully-connected neural network (multi-layer perceptron) in plain JavaScript.
// Layers: input -> hidden (ReLU) -> hidden (ReLU) -> 1 output (linear), plus a direct linear "skip" path from
// the inputs to the output (so the network can start as a simple weighted sum). Trained with Adam on squared error.
// No libraries, so the same file runs in Node (training) and later inside the game.

export class MLP {
    constructor(sizes, seed = 1) {
        this.sizes = sizes;                 // e.g. [290, 128, 64, 1]
        this.W = []; this.b = [];
        let s = seed >>> 0;
        const rand = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
        for (let l = 0; l < sizes.length - 1; l++) {
            const nIn = sizes[l], nOut = sizes[l + 1];
            const w = new Float32Array(nIn * nOut);
            const scale = Math.sqrt(2 / nIn); // He initialisation for ReLU
            for (let i = 0; i < w.length; i++) w[i] = gauss() * scale * (l === sizes.length - 2 ? 0.1 : 1);
            this.W.push(w);
            this.b.push(new Float32Array(nOut));
        }
        this.S = new Float32Array(sizes[0]); // skip path: input -> output
        this._initAdam();
    }

    _initAdam() {
        this.mW = this.W.map(w => new Float32Array(w.length)); this.vW = this.W.map(w => new Float32Array(w.length));
        this.mb = this.b.map(b => new Float32Array(b.length)); this.vb = this.b.map(b => new Float32Array(b.length));
        this.mS = new Float32Array(this.S.length); this.vS = new Float32Array(this.S.length);
        this.step = 0;
    }

    // Single prediction.
    predict(x) {
        let a = x;
        for (let l = 0; l < this.W.length; l++) {
            const nIn = this.sizes[l], nOut = this.sizes[l + 1], W = this.W[l], b = this.b[l];
            const out = new Float32Array(nOut);
            for (let j = 0; j < nOut; j++) out[j] = b[j];
            for (let i = 0; i < nIn; i++) {
                const ai = a[i];
                if (ai === 0) continue; // inputs are mostly zeros (card one-hots)
                const row = i * nOut;
                for (let j = 0; j < nOut; j++) out[j] += ai * W[row + j];
            }
            if (l < this.W.length - 1) for (let j = 0; j < nOut; j++) if (out[j] < 0) out[j] = 0;
            a = out;
        }
        let skip = 0;
        for (let i = 0; i < x.length; i++) if (x[i] !== 0) skip += this.S[i] * x[i];
        return a[0] + skip;
    }

    // One Adam step on a mini-batch. X: array of Float32Array inputs, y: targets. Returns mean squared error.
    trainBatch(X, y, lr = 1e-3, l2 = 1e-5) {
        const L = this.W.length, n = X.length;
        const gW = this.W.map(w => new Float32Array(w.length)), gb = this.b.map(b => new Float32Array(b.length));
        const gS = new Float32Array(this.S.length);
        let loss = 0;
        for (let s = 0; s < n; s++) {
            const acts = [X[s]];
            for (let l = 0; l < L; l++) {
                const nIn = this.sizes[l], nOut = this.sizes[l + 1], W = this.W[l], a = acts[l];
                const out = new Float32Array(nOut);
                out.set(this.b[l]);
                for (let i = 0; i < nIn; i++) { const ai = a[i]; if (ai === 0) continue; const row = i * nOut; for (let j = 0; j < nOut; j++) out[j] += ai * W[row + j]; }
                if (l < L - 1) for (let j = 0; j < nOut; j++) if (out[j] < 0) out[j] = 0;
                acts.push(out);
            }
            const x0 = X[s];
            let skip = 0;
            for (let i = 0; i < x0.length; i++) if (x0[i] !== 0) skip += this.S[i] * x0[i];
            const err = acts[L][0] + skip - y[s];
            loss += err * err;
            for (let i = 0; i < x0.length; i++) if (x0[i] !== 0) gS[i] += (2 * err / n) * x0[i];
            let delta = new Float32Array([2 * err / n]);
            for (let l = L - 1; l >= 0; l--) {
                const nIn = this.sizes[l], nOut = this.sizes[l + 1], W = this.W[l], a = acts[l];
                const gWl = gW[l], gbl = gb[l];
                for (let j = 0; j < nOut; j++) gbl[j] += delta[j];
                const prev = l > 0 ? new Float32Array(nIn) : null;
                for (let i = 0; i < nIn; i++) {
                    const ai = a[i], row = i * nOut;
                    let sum = 0;
                    for (let j = 0; j < nOut; j++) { if (ai !== 0) gWl[row + j] += ai * delta[j]; if (prev) sum += W[row + j] * delta[j]; }
                    if (prev) prev[i] = a[i] > 0 ? sum : 0; // ReLU derivative (a = post-activation)
                }
                delta = prev;
            }
        }
        // Adam update
        this.step++;
        const b1 = 0.9, b2 = 0.999, eps = 1e-8, c1 = 1 - Math.pow(b1, this.step), c2 = 1 - Math.pow(b2, this.step);
        const upd = (p, g, m, v, decay) => {
            for (let i = 0; i < p.length; i++) {
                const gi = g[i] + decay * p[i];
                m[i] = b1 * m[i] + (1 - b1) * gi;
                v[i] = b2 * v[i] + (1 - b2) * gi * gi;
                p[i] -= lr * (m[i] / c1) / (Math.sqrt(v[i] / c2) + eps);
            }
        };
        for (let l = 0; l < L; l++) { upd(this.W[l], gW[l], this.mW[l], this.vW[l], l2); upd(this.b[l], gb[l], this.mb[l], this.vb[l], 0); }
        upd(this.S, gS, this.mS, this.vS, 0);
        return loss / n;
    }

    // Compact JSON: weights as base64 Float32 (about 150 KB for 290-128-64-1).
    toJSON() {
        const enc = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
        return { sizes: this.sizes, W: this.W.map(enc), b: this.b.map(enc), S: enc(this.S) };
    }
    static fromJSON(j) {
        const net = new MLP(j.sizes);
        const dec = (s) => { const buf = Buffer.from(s, 'base64'); return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)); };
        net.W = j.W.map(dec); net.b = j.b.map(dec);
        if (j.S) net.S = dec(j.S);
        net._initAdam();
        return net;
    }
    // Plain arrays for passing to worker threads.
    exportParams() { return { sizes: this.sizes, W: this.W.map(w => w.slice()), b: this.b.map(b => b.slice()), S: this.S.slice() }; }
    static fromParams(p) { const n = new MLP(p.sizes); n.W = p.W; n.b = p.b; if (p.S) n.S = p.S; return n; }
}
