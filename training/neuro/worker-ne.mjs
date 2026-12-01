import { parentPort } from 'node:worker_threads';
import { duplicateNE } from './ne-sim.mjs';
parentPort.on('message', (job) => {
    try { parentPort.postMessage({ id: job.id, ok: true, result: duplicateNE({ ...job, params: Float64Array.from(job.params) }) }); }
    catch (e) { parentPort.postMessage({ id: job.id, ok: false, error: String(e && e.stack || e) }); }
});
