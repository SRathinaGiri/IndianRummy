// worker-nn.mjs - runs self-play / evaluation deals for the Stage 2 coordinator.
import { parentPort } from 'node:worker_threads';
import { playMixedDeal, getNet } from './selfplay.mjs';

parentPort.on('message', (job) => {
    try {
        if (job.nets) for (const [id, params] of Object.entries(job.nets)) getNet(id, params);
        if (job.kind === 'generate') {
            // deals with recording: return features + targets as one packed Float32Array
            const xs = [], ys = [];
            let deals = 0, nnWins = 0, nnSeats = 0;
            for (const d of job.deals) {
                const r = playMixedDeal({ ...d, netId: job.netId, opponentNetId: job.opponentNetId, temperature: job.temperature, stockSamples: job.stockSamples, record: true });
                deals++;
                d.seats.forEach((s, i) => { if (s === 'nn') { nnSeats++; if (r.winner === i) nnWins++; } });
                for (const s of r.samples) { xs.push(s.x); ys.push(r.outcome[s.seat]); }
            }
            const dim = xs.length ? xs[0].length : 0;
            const X = new Float32Array(xs.length * dim);
            xs.forEach((x, i) => X.set(x, i * dim));
            parentPort.postMessage({ id: job.id, ok: true, result: { X, y: Float32Array.from(ys), dim, deals, nnWins, nnSeats } }, [X.buffer]);
        } else if (job.kind === 'match') {
            // duplicate match: candidate ('nn') in each seat, opponent kind elsewhere
            const edges = []; let wins = 0, deals = 0, jokerFreeWins = 0, stalled = 0;
            for (const seed of job.seeds) {
                let edge = 0;
                for (let seat = 0; seat < job.players; seat++) {
                    const seats = Array.from({ length: job.players }, (_, i) => (i === seat ? job.candidate : job.opponent));
                    const r = playMixedDeal({ seed, seats, netId: job.netId, opponentNetId: job.opponentNetId, temperature: 0, stockSamples: job.stockSamples });
                    edge += r.outcome[seat] * 100; // my coins minus the average opponent's
                    deals++;
                    if (r.winner === seat) { wins++; if (r.jokerFree) jokerFreeWins++; }
                    if (r.winner === null) stalled++;
                }
                edges.push(edge / job.players);
            }
            parentPort.postMessage({ id: job.id, ok: true, result: { edges, wins, deals, jokerFreeWins, stalled } });
        }
    } catch (e) {
        parentPort.postMessage({ id: job.id, ok: false, error: String(e && e.stack || e) });
    }
});
