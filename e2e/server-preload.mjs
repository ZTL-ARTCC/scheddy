import { createRequire } from 'node:module';

// Production runs under Bun, which has a global `require` (ulid needs it for crypto). Node ESM doesn't.
globalThis.require ??= createRequire(import.meta.url);

// adapter-node waits for open DB connections before exiting; exit promptly so V8 coverage is written.
process.on('SIGTERM', () => setTimeout(() => process.exit(0), 300));
