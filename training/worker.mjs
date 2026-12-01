// worker.mjs - runs duplicate matches for the coordinator (one per CPU thread).
import { parentPort } from 'node:worker_threads';
import { duplicateMatch } from './sim.mjs';

parentPort.on('message', (job) => {
    try {
        const result = duplicateMatch(job);
        parentPort.postMessage({ id: job.id, ok: true, result });
    } catch (e) {
        parentPort.postMessage({ id: job.id, ok: false, error: String(e && e.stack || e) });
    }
});
