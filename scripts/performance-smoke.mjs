import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  'duration-ms': { type: 'string', default: process.env.WSS_LOAD_DURATION_MS ?? '10000' },
  concurrency: { type: 'string', default: process.env.WSS_LOAD_CONCURRENCY ?? '10' },
  path: { type: 'string', default: process.env.WSS_LOAD_PATH ?? '/healthz' }
} });
const origin = new URL(process.env.WSS_LOAD_URL ?? 'http://127.0.0.1:3000');
const durationMs = Number(values['duration-ms']);
const concurrency = Number(values.concurrency);
if (!['127.0.0.1', '::1', '[::1]', 'localhost'].includes(origin.hostname)) {
  throw new Error('Performance smoke is restricted to loopback. Set WSS_LOAD_URL to a local app URL.');
}
if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password) {
  throw new Error('WSS_LOAD_URL must be a local HTTP(S) URL without embedded credentials.');
}
if (!Number.isInteger(durationMs) || durationMs < 1000 || durationMs > 60000) {
  throw new Error('Use a duration between 1000 and 60000 milliseconds.');
}
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 50) {
  throw new Error('Use concurrency between 1 and 50.');
}
if (!/^\/[a-zA-Z0-9/_-]*$/.test(values.path)) throw new Error('Choose a simple local API path.');

const target = new URL(values.path, origin);
const deadline = Date.now() + durationMs;
const samples = [];
async function worker() {
  while (Date.now() < deadline) {
    const started = performance.now();
    try {
      const response = await fetch(target, { signal: AbortSignal.timeout(5000) });
      await response.body?.cancel();
      samples.push({ elapsedMs: performance.now() - started, status: response.status });
    } catch (error) {
      samples.push({ elapsedMs: performance.now() - started, error: error.name ?? 'RequestError' });
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, worker));
const sorted = samples.map(sample => sample.elapsedMs).sort((a, b) => a - b);
const percentile = fraction => sorted.length ? Number(sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)].toFixed(1)) : null;
const failures = samples.filter(sample => sample.error || sample.status < 200 || sample.status >= 300).length;
const measuredSeconds = durationMs / 1000;
console.log(JSON.stringify({
  url: target.toString(), durationMs, concurrency, requests: samples.length,
  requestsPerSecond: Number((samples.length / measuredSeconds).toFixed(1)),
  failures, p50Ms: percentile(0.5), p95Ms: percentile(0.95), maxMs: sorted.length ? Number(sorted.at(-1).toFixed(1)) : null
}, null, 2));
if (!samples.length || failures) process.exitCode = 1;
