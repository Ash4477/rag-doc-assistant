// Usage: npm run sample:pdf  (writes samples/acme-remote-work-policy.pdf for the demo)
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildSamplePdf } from './samplePdf.js';

const target = path.resolve(process.argv[2] ?? 'acme-remote-work-policy.pdf');
await mkdir(path.dirname(target), { recursive: true });
await writeFile(target, buildSamplePdf());
console.log(`Wrote ${target}`);
