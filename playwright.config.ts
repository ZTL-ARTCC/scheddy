import { defineConfig } from '@playwright/test';
import { NAMES, baseUrl } from './e2e/env';

export default defineConfig({
	testDir: 'e2e',
	globalSetup: './e2e/global-setup.ts',
	workers: 1,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: [
		['list'],
		['html', { open: 'never' }],
		['junit', { outputFile: 'test-results/junit.xml' }]
	],
	use: {
		browserName: 'chromium',
		timezoneId: 'America/New_York',
		permissions: ['clipboard-read', 'clipboard-write'],
		trace: 'retain-on-failure',
		launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH }
	},
	projects: NAMES.map((name) => ({
		name,
		use: { baseURL: baseUrl(name) }
	}))
});
