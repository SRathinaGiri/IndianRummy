// nepool.mjs - worker threads for neuroevolution matches.
import { Worker } from 'node:worker_threads';
import { defaultThreads, summarize } from '../pool.mjs';
export { defaultThreads, summarize };

export class NEPool {
    constructor(threads = defaultThreads()) {
        this.workers = Array.from({ length: threads }, () => new Worker(new URL('./worker-ne.mjs', import.meta.url)));
        this.idle = [...this.workers]; this.queue = []; this.pending = new Map(); this.nextId = 1;
        for (const w of this.workers) {
            w.on('message', (m) => { const p = this.pending.get(m.id); this.pending.delete(m.id); this.idle.push(w); this._pump(); m.ok ? p.resolve(m.result) : p.reject(new Error(m.error)); });
            w.on('error', (e) => console.error('worker error', e));
        }
    }
    _pump() { while (this.idle.length && this.queue.length) this.idle.pop().postMessage(this.queue.shift()); }
    run(job) { return new Promise((resolve, reject) => { const id = this.nextId++; this.pending.set(id, { resolve, reject }); this.queue.push({ ...job, id }); this._pump(); }); }
    async match(params, seeds, players = 3, chunk = 8) {
        const parts = [];
        for (let i = 0; i < seeds.length; i += chunk) parts.push(this.run({ params: Array.from(params), seeds: seeds.slice(i, i + chunk), players }));
        const rs = await Promise.all(parts);
        return rs.reduce((a, r) => ({ edges: a.edges.concat(r.edges), wins: a.wins + r.wins, deals: a.deals + r.deals, jokerFreeWins: a.jokerFreeWins + r.jokerFreeWins, stalled: a.stalled + r.stalled }),
            { edges: [], wins: 0, deals: 0, jokerFreeWins: 0, stalled: 0 });
    }
    close() { return Promise.all(this.workers.map(w => w.terminate())); }
}
