// Compiles and attacks run in their own thread, so a slow program can be stopped.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { answer, check } from './work.mjs';
if (!isMainThread) parentPort.postMessage(await answer(workerData.kind, workerData));
let running = 0;
export function job(kind, data) {
  const source = check(data.source); if (running >= 4) throw new Error('Blud is busy. Try again in a few seconds'); running++;
  return new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { workerData: { ...data, source, kind }, resourceLimits: { maxOldGenerationSizeMb: 256 } }), t = setTimeout(() => { w.terminate(); no(new Error('Stopped after 20 seconds')); }, 20000); w.once('message', v => v.internal ? no(new Error('Blud hit a problem with this program')) : ok(v)); w.once('error', () => no(new Error('Blud hit a problem with this program'))); w.once('exit', () => { clearTimeout(t); running--; no(new Error('Blud hit a problem with this program')); }); });
}
