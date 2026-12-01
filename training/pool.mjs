// pool.mjs - a small worker-thread pool that splits seed lists across CPU threads.
import { Worker } from 'node:worker_threads';
import os from 'node:os';

export function defaultThreads() {
    const n = os.cpus().length;
    return Math.max(1, n - 2); // leave two threads free so the PC stays usable
}

export class Pool {
    constructor(threads = defaultThreads()) {
        this.workers = Array.from({ length: threads }, () => new Worker(new URL('./worker.mjs', import.meta.url)));
        this.idle = [...this.workers];
        this.queue = [];
        this.pending = new Map();
        this.nextId = 1;
        for (const w of this.workers) {
            w.on('message', (msg) => {
                const p = this.pending.get(msg.id);
                this.pending.delete(msg.id);
                this.idle.push(w);
                this._pump();
                if (msg.ok) p.resolve(msg.result); else p.reject(new Error(msg.error));
            });
            w.on('error', (e) => console.error('worker error', e));
        }
    }
    _pump() {
        while (this.idle.length && this.queue.length) {
            const w = this.idle.pop();
            const job = this.queue.shift();
            w.postMessage(job);
        }
    }
    run(job) {
        return new Promise((resolve, reject) => {
            const id = this.nextId++;
            this.pending.set(id, { resolve, reject });
            this.queue.push({ ...job, id });
            this._pump();
        });
    }
    // Duplicate match split into chunks across the threads; results merged.
    async match({ candidate, baseline, seeds, players, hiddenJoker, chunk = 10 }) {
        const parts = [];
        for (let i = 0; i < seeds.length; i += chunk) {
            parts.push(this.run({ candidate, baseline, seeds: seeds.slice(i, i + chunk), players, hiddenJoker }));
        }
        const results = await Promise.all(parts);
        return results.reduce((acc, r) => ({
            edges: acc.edges.concat(r.edges), wins: acc.wins + r.wins, deals: acc.deals + r.deals,
            jokerFreeWins: acc.jokerFreeWins + r.jokerFreeWins, stalled: acc.stalled + r.stalled
        }), { edges: [], wins: 0, deals: 0, jokerFreeWins: 0, stalled: 0 });
    }
    close() { return Promise.all(this.workers.map(w => w.terminate())); }
}

export function summarize(edges) {
    const n = edges.length;
    const mean = edges.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(edges.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1));
    const se = sd / Math.sqrt(n);
    return { mean, se, lo: mean - 1.96 * se, hi: mean + 1.96 * se, n };
}
