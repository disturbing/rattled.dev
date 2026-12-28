// The Worker is the Rattle program that src/main.rs starts. This only bounds what it asks GitHub for: 15 seconds a request,
// answer included, and no redirects. rattle-cloudflare v0.27.0 has a call for each of the two, but none for both.
const send = globalThis.fetch;
globalThis.fetch = (url, options) => send(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(15000) });

export { default } from '../build/shim.mjs';
