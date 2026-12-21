import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import mysql, { type Connection } from 'mysql2/promise';
import MCR from 'monocart-coverage-reports';
import * as devalue from 'devalue';
import { DateTime } from 'luxon';
import mcrOptions from '../mcr.config';
import { MOCK, MASTER_KEY, dbUrl, type ProjectName } from './env';
import { seed, token, U, type Who } from './seed';
import type { Mail, MockState } from './mocks';

export { expect, MASTER_KEY, token };
export { U, T, S, availability } from './seed';
export type { Who };

export function mailText(m: Mail) {
	const unQP = m.raw
		.replace(/=\r\n/g, '')
		.replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
	const b64 = [
		...m.raw.matchAll(
			/Content-Transfer-Encoding: base64\r\n(?:[^\r\n]+\r\n)*\r\n([A-Za-z0-9+/=\r\n]+)/g
		)
	]
		.map((x) => Buffer.from(x[1].replace(/\r\n/g, ''), 'base64').toString('utf8'))
		.join('\n');
	return unQP + '\n' + b64;
}

// nodemailer RFC 2047-encodes non-ASCII subjects (e.g. ICU's U+202F before AM/PM on some Node versions)
export function subject(m: Mail) {
	const raw = m.raw.match(/^Subject: (.*(?:\r\n[ \t].*)*)/m)![1].replace(/\r\n[ \t]/g, ' ');
	return raw.replace(/=\?UTF-8\?([QB])\?([^?]*)\?=\s*/gi, (_, enc: string, s: string) =>
		enc.toUpperCase() === 'B'
			? Buffer.from(s, 'base64').toString('utf8')
			: Buffer.from(
					s
						.replace(/_/g, ' ')
						.replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))),
					'latin1'
				).toString('utf8')
	);
}

export interface ActionResult {
	type: 'success' | 'failure' | 'redirect' | 'error';
	status: number;
	location?: string;
	data?: any;
	text: string;
}

interface Fixtures {
	project: ProjectName;
	swapped: boolean;
	db: Connection;
	loginAs: (who: Who) => Promise<void>;
	mock: (state: Partial<MockState>) => Promise<void>;
	mail: {
		list: () => Promise<Mail[]>;
		to: (who: Who) => Promise<Mail[]>;
		wait: (n: number) => Promise<Mail[]>;
	};
	pastes: () => Promise<string[]>;
	api: (path: string, init?: RequestInit & { key?: string | null }) => Promise<Response>;
	pageData: (path: string) => Promise<any>;
	/** Non-string values post as a `dataType: 'json'` superform. */
	action: (path: string, fields?: Record<string, unknown>) => Promise<ActionResult>;
	_reset: void;
	_coverage: void;
}

const mcr = MCR(mcrOptions);

export const test = base.extend<Fixtures>({
	project: async ({}, use, info) => use(info.project.name as ProjectName),
	swapped: async ({ project }, use) => use(project === 'on'),
	db: async ({ project }, use) => {
		const conn = await mysql.createConnection(dbUrl(project));
		await use(conn);
		await conn.end();
	},
	_reset: [
		async ({ db }, use) => {
			await seed(db);
			await fetch(`${MOCK}/__mock`, { method: 'POST', body: '{}' });
			await use();
		},
		{ auto: true }
	],
	_coverage: [
		async ({ page }, use) => {
			await page.coverage.startJSCoverage({ resetOnNavigation: false });
			await use();
			const entries = await page.coverage.stopJSCoverage();
			// MCR can't fetch maps at report time (servers are gone), so attach them from disk.
			const withMaps = entries
				.filter((e) => e.url.includes('/_app/immutable/'))
				.map((e) => {
					const file = `build/client${new URL(e.url).pathname}.map`;
					return existsSync(file) ? { ...e, sourceMap: JSON.parse(readFileSync(file, 'utf8')) } : e;
				});
			await mcr.add(withMaps);
		},
		{ auto: true }
	],
	loginAs: async ({ context, baseURL }, use) =>
		use(async (who) => {
			await context.addCookies([{ name: 'scheddy_token', value: token(who), url: baseURL! }]);
		}),
	mock: async ({}, use) =>
		use(async (state) => {
			await fetch(`${MOCK}/__mock`, { method: 'POST', body: JSON.stringify(state) });
		}),
	mail: async ({}, use) => {
		const list = async (): Promise<Mail[]> => (await fetch(`${MOCK}/__mail`)).json();
		await use({
			list,
			to: async (who) => (await list()).filter((m) => m.to.includes(`${who}@example.com`)),
			wait: async (n) => {
				for (let i = 0; i < 50; i++) {
					const m = await list();
					if (m.length >= n) return m;
					await new Promise((r) => setTimeout(r, 100));
				}
				return list();
			}
		});
	},
	pageData: async ({ page }, use) =>
		use(async (path) => {
			const url = new URL(path, 'http://x');
			const res = await page.request.get(
				`${url.pathname.replace(/\/$/, '')}/__data.json${url.search}`
			);
			const j = await res.json();
			if (j.type === 'redirect') return { redirect: j.location };
			const node = j.nodes.filter((n: any) => n?.type === 'data').at(-1);
			return devalue.unflatten(node.data);
		}),
	action: async ({ page, baseURL }, use) =>
		use(async (path, fields = {}) => {
			const json = Object.values(fields).some((v) => typeof v !== 'string');
			const res = await page.request.post(path, {
				form: json
					? { __superform_json: devalue.stringify(fields) }
					: (fields as Record<string, string>),
				headers: { origin: baseURL!, 'x-sveltekit-action': 'true', accept: 'application/json' },
				maxRedirects: 0
			});
			const text = await res.text();
			let j: any;
			try {
				j = JSON.parse(text);
			} catch {
				return { type: 'error', status: res.status(), text };
			}
			return { ...j, data: j.data ? devalue.parse(j.data) : undefined, text: JSON.stringify(j) };
		}),
	pastes: async ({}, use) => use(async () => (await fetch(`${MOCK}/__pastes`)).json()),
	api: async ({ baseURL }, use) =>
		use((path, init = {}) => {
			const { key = MASTER_KEY, ...rest } = init;
			const headers = new Headers(rest.headers);
			if (key) headers.set('Authorization', `Bearer ${key}`);
			return fetch(baseURL + path, { ...rest, headers, redirect: 'manual' });
		})
});

// bits-ui Select triggers are buttons, not comboboxes.
export async function choose(page: Page, trigger: string | RegExp, option: string | RegExp) {
	await page.getByRole('button').filter({ hasText: trigger }).first().click();
	await page.getByRole('option', { name: option }).first().click();
}

export async function pickDate(page: Page, trigger: Locator, iso: string) {
	await trigger.click();
	const day = page.locator(`[data-bits-day][data-value="${iso}"]:not([data-outside-month])`);
	if (!(await day.isVisible())) await page.getByRole('button', { name: /next/i }).last().click();
	await day.click();
	await page.keyboard.press('Escape');
}

export async function pickUser(page: Page, label: string, search: string, option: string | RegExp) {
	await page.getByRole('combobox', { name: label }).click();
	await page.getByPlaceholder('Search users...').pressSequentially(search, { delay: 20 });
	await page.getByRole('option', { name: option }).click();
}

export const onlyOff = (swapped: boolean) => test.skip(swapped, 'setting-off behavior');
export const onlyOn = (swapped: boolean) =>
	test.skip(!swapped, 'students-set-availability behavior');
export const userName = (who: Who) => `${U[who].firstName} ${U[who].lastName}`;

export const isoDay = (days: number) => DateTime.utc().plus({ days }).toISODate()!;
export const newSessions = async (db: Connection): Promise<any[]> =>
	((await db.query("SELECT * FROM session WHERE id NOT LIKE 'sess-%'")) as any)[0];
export const book = (
	type: string,
	slot: string | { slot: string; mentor: number },
	timezone = 'America/New_York'
) => ({
	sessionType: type,
	slot: typeof slot === 'string' ? slot : `${slot.slot}@${slot.mentor}`,
	timezone
});
