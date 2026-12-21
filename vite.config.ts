import { sentrySvelteKit } from '@sentry/sveltekit';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
	plugins: [
		sentrySvelteKit({
			// load wrappers hide the real modules from e2e coverage
			autoInstrument: process.env.SCHEDDY_E2E_BUILD !== 'true',
			sourceMapsUploadOptions: {
				org: 'ztl-artcc',
				project: 'scheddy'
			}
		}),
		sveltekit(),
		tailwindcss()
	]
});
