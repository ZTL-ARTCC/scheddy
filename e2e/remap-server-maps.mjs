// adapter-node re-bundles .svelte-kit/output/server without following its source maps, so
// build/server maps stop at .svelte-kit/adapter-node/*. Chain them back to src/ for coverage.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import remapping from '@jridgewell/remapping';

const out = resolve('.svelte-kit/output/server');
const files = readdirSync('build/server', { recursive: true }).filter((f) => f.endsWith('.js.map'));
for (const f of files) {
	const mapPath = join('build/server', f);
	const map = JSON.parse(readFileSync(mapPath, 'utf8'));
	const remapped = remapping(map, (source, ctx) => {
		if (ctx.depth > 1) return null;
		const abs = resolve(dirname(mapPath), source);
		const inner = join(out, relative(resolve('.svelte-kit/adapter-node'), abs)) + '.map';
		return existsSync(inner) ? readFileSync(inner, 'utf8') : null;
	});
	writeFileSync(mapPath, remapped.toString());
}
console.log(`remapped ${files.length} server source maps`);
