import { compile, attack } from './engine.js';
// One attack per worker; the page stops it by ending the worker.
onmessage = ({ data }) => {
  const P = compile(data.source), A = attack(P, data.seed), t0 = performance.now(), limit = data.seconds * 1000;
  const tick = () => {
    const r = A.run(50), ms = performance.now() - t0, done = r.done || ms >= limit;
    postMessage({ stats: A.stats, ms, done, found: r.found });
    if (!done) setTimeout(tick);
  };
  tick();
};
