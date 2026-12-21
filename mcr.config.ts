import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { compile } from 'svelte/compiler';
import type { CoverageReportOptions } from 'monocart-coverage-reports';

const appSource = (path: string) =>
	path.startsWith('src/') &&
	!path.startsWith('src/lib/components/ui/') &&
	!path.endsWith('.d.ts') &&
	/\.(ts|svelte)$/.test(path);

const options: CoverageReportOptions = {
	name: 'Scheddy E2E coverage',
	outputDir: './coverage',
	entryFilter: (entry) =>
		entry.url.includes('/_app/immutable/') || entry.url.includes('/build/server/'),
	sourceFilter: appSource,
	outputFilter: (file) => appSource(file.sourcePath),
	sourcePath: (path) => path.replace(/^(\.\.\/)+/, ''),
	// Files no test loaded still count, as 0%. They must be compiled to JS for MCR to parse.
	all: {
		dir: ['./src'],
		filter: (path) => appSource(relative(process.cwd(), path)),
		transformer: async (entry) => {
			const file = fileURLToPath(entry.url);
			if (file.endsWith('.svelte')) {
				const original = entry.source;
				const { js } = compile(original, { filename: file, generate: 'client' });
				entry.source = js.code;
				entry.sourceMap = { ...js.map, sources: [file], sourcesContent: [original] };
			} else {
				const out = ts.transpileModule(entry.source, {
					fileName: file,
					compilerOptions: {
						target: ts.ScriptTarget.ES2022,
						module: ts.ModuleKind.ESNext,
						sourceMap: true,
						inlineSources: true
					}
				});
				entry.source = out.outputText.replace(/\/\/# sourceMappingURL=.*$/m, '');
				entry.sourceMap = { ...JSON.parse(out.sourceMapText!), sources: [file] };
			}
		}
	},
	reports: ['v8', 'lcovonly', 'console-summary', 'markdown-summary']
};
export default options;
