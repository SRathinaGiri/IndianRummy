// nnpool.mjs - worker-thread pool for Stage 2 (self-play generation and matches).
import { Worker } from 'node:worker_threads';
import { defaultThreads, summarize } from '../pool.mjs';
export { defaultThreads, summarize };

export class NNPool {
    constructor(threads = defaultThreads()) {
        this.workers = Array.from({ length: threads }, () => new Worker(new URL('./worker-nn.mjs', import.meta.url)));
        this.idle = [...this.workers]; this.queue = []; this.pending = new Map(); this.nextId = 1;
        this.netVersion = new Map(); // worker -> version of nets it already holds
        for (const w of this.workers) {
            w.on('message', (msg) => {
                const p = this.pending.get(msg.id); this.pending.delete(msg.id);
                this.idle.push(w); this._pump();
                if (msg.ok) p.resolve(msg.result); else p.reject(new Error(msg.error));
            });
            w.on('error', (e) => console.error('worker error', e));
        }
    }
    setNets(nets, version) { this.nets = nets; this.version = version; }
    _pump() {
        while (this.idle.length && this.queue.length) {
            const w = this.idle.pop(); const job = this.queue.shift();
            if (this.netVersion.get(w) !== this.version) { job.nets = this.nets; this.netVersion.set(w, this.version); }
            w.postMessage(job);
        }
    }
    run(job) {
        return new Promise((resolve, reject) => {
            const id = this.nextId++; this.pending.set(id, { resolve, reject });
            this.queue.push({ ...job, id }); this._pump();
        });
    }
    async generate({ deals, temperature, stockSamples, chunk = 6 }) {
        const parts = [];
        for (let i = 0; i < deals.length; i += chunk) parts.push(this.run({ kind: 'generate', deals: deals.slice(i, i + chunk), netId: 'cur', opponentNetId: 'opp', temperature, stockSamples }));
        return Promise.all(parts);
    }
    async match({ candidate, opponent, seeds, players = 3, stockSamples = 4, chunk = 4 }) {
        const parts = [];
        for (let i = 0; i < seeds.length; i += chunk) parts.push(this.run({ kind: 'match', candidate, opponent, seeds: seeds.slice(i, i + chunk), players, netId: 'cur', opponentNetId: 'opp', stockSamples }));
        const rs = await Promise.all(parts);
        return rs.reduce((a, r) => ({ edges: a.edges.concat(r.edges), wins: a.wins + r.wins, deals: a.deals + r.deals, jokerFreeWins: a.jokerFreeWins + r.jokerFreeWins, stalled: a.stalled + r.stalled }),
            { edges: [], wins: 0, deals: 0, jokerFreeWins: 0, stalled: 0 });
    }
    close() { return Promise.all(this.workers.map(w => w.terminate())); }
}
