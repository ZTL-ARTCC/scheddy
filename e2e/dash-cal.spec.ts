import { test, expect, U, T, S, onlyOff } from './fixtures';
import type { Page } from '@playwright/test';
import { DateTime } from 'luxon';

test.beforeEach(({ swapped }) => onlyOff(swapped));

const D = DateTime.now().setZone('America/New_York').plus({ days: 10 }).startOf('day');
const at = (h: number, m = 0) => D.set({ hour: h, minute: m }).toUTC().toISO()!;

async function seedDay(db: any) {
	await db.query('INSERT INTO sessionType SET ?', {
		id: 'type-short',
		name: 'Quick',
		category: 'Minor Fields',
		length: 20,
		order: 5,
		rating: 1,
		bookable: 1
	});
	const rows = [
		{ id: 'cal-a', mentor: U.mentor.id, student: U.student.id, type: T.twr.id, start: at(9) },
		{ id: 'cal-b', mentor: U.mentor2.id, student: U.obs.id, type: T.app.id, start: at(9, 30) },
		{ id: 'cal-c', mentor: U.mentor.id, student: U.visitor.id, type: T.gnd.id, start: at(10) },
		{ id: 'cal-d', mentor: U.mentor.id, student: U.student.id, type: 'type-short', start: at(13) },
		{ id: 'cal-e', mentor: U.mentor2.id, student: U.student.id, type: T.ots.id, start: at(23) }
	];
	for (const r of rows) await db.query('INSERT INTO session SET ?', { timezone: 'UTC', ...r });
}

async function open(page: Page, who: 'mentor' | 'staff', loginAs: (w: any) => Promise<void>) {
	await loginAs(who);
	await page.clock.setFixedTime(D.set({ hour: 8 }).toJSDate());
	await page.goto('/dash/cal');
}

const event = (page: Page, text: string) => page.locator('a.absolute').filter({ hasText: text });

test('week view lays out overlapping, short and overnight sessions', async ({
	page,
	loginAs,
	db
}) => {
	await seedDay(db);
	await open(page, 'mentor', loginAs);
	await expect(page.getByRole('heading', { level: 1 })).toContainText(D.monthShort!);
	await expect(event(page, 'Tower')).toHaveCount(1);
	await expect(event(page, 'Tower')).toHaveAttribute('href', '/dash/sessions/cal-a');
	await expect(event(page, 'Approach')).not.toHaveAttribute('href', /.+/);
	const a = await event(page, 'Tower').getAttribute('style');
	const b = await event(page, 'Approach').getAttribute('style');
	expect(a).toContain('left: 0%');
	expect(b).not.toContain('left: 0%');
	await expect(event(page, 'Quick')).toContainText('1:00 PM');
	await expect(event(page, 'Center OTS').first()).toBeVisible();
});

test('color by mentor and back', async ({ page, loginAs, db }) => {
	await seedDay(db);
	await open(page, 'mentor', loginAs);
	const style = () => event(page, 'Quick').getAttribute('style');
	const byType = await style();
	await page
		.locator('[data-dropdown-menu-trigger]')
		.filter({ hasText: /Color by Type/ })
		.click();
	await page.getByRole('menuitem', { name: 'Mentor' }).click();
	await expect(
		page.locator('[data-dropdown-menu-trigger]').filter({ hasText: 'Color by Mentor' })
	).toBeVisible();
	const byMentor = await style();
	expect(byMentor).not.toBe(byType);
	const bg = (text: string) =>
		event(page, text)
			.first()
			.evaluate((e) => getComputedStyle(e).backgroundColor);
	expect(await bg('Quick')).toBe(await bg('Tower'));
	await page
		.locator('[data-dropdown-menu-trigger]')
		.filter({ hasText: /Color by Mentor/ })
		.click();
	await page.getByRole('menuitem', { name: 'Session Type' }).click();
	expect(await style()).toBe(byType);
});

test('day view and navigation', async ({ page, loginAs, db }) => {
	await seedDay(db);
	await open(page, 'staff', loginAs);
	const heading = page.getByRole('heading', { level: 1 });
	const nav = page
		.getByRole('button', { name: 'Today' })
		.locator('xpath=..')
		.locator(':scope > button');

	await page.locator('[data-dropdown-menu-trigger]').filter({ hasText: 'Week' }).click();
	await page.getByRole('menuitem', { name: 'Day' }).click();
	await expect(heading).toHaveText(`${D.monthLong} ${D.day}, ${D.year}`);
	await expect(event(page, 'Approach')).toHaveAttribute('href', '/dash/sessions/cal-b');

	await nav.last().click();
	const next = D.plus({ days: 1 });
	await expect(heading).toHaveText(`${next.monthLong} ${next.day}, ${next.year}`);
	await expect(event(page, 'Center OTS')).toHaveAttribute('style', /top: 0rem/);
	await nav.first().click();
	await nav.first().click();
	const prev = D.minus({ days: 1 });
	await expect(heading).toHaveText(`${prev.monthLong} ${prev.day}, ${prev.year}`);
	await page.getByRole('button', { name: 'Today' }).click();
	await expect(heading).toHaveText(`${D.monthLong} ${D.day}, ${D.year}`);

	await page.locator('[data-dropdown-menu-trigger]').filter({ hasText: 'Day' }).click();
	await page.getByRole('menuitem', { name: 'Week' }).click();
	const headingWeek = await heading.textContent();
	await nav.last().click();
	await expect(heading).not.toHaveText(headingWeek!);
	await nav.first().click();
	await expect(heading).toHaveText(headingWeek!);
});

test('create link opens the create page', async ({ page, loginAs }) => {
	await open(page, 'mentor', loginAs);
	await page
		.getByRole('link', { name: /Create|New/ })
		.last()
		.click();
	await expect(page).toHaveURL(/\/dash\/sessions\/create$/);
});

test('cancelled sessions: mentors see their own, staff see all', async ({ page, loginAs, db }) => {
	await db.query('INSERT INTO session SET ?', {
		id: 'sess-cancelled2',
		mentor: U.mentor2.id,
		student: U.obs.id,
		type: T.gnd.id,
		start: at(12),
		timezone: 'UTC',
		cancelled: 1
	});
	await loginAs('mentor');
	await page.goto('/dash/cal/cancelled');
	const rows = page.locator('tbody tr');
	await expect(rows).toHaveCount(1);
	await expect(rows.first()).toContainText('Sam Student');
	await expect(rows.first().getByRole('link', { name: 'Mike Mentor' })).toBeVisible();
	await rows.first().getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Copy session ID' }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(S.cancelled.id);
	await page.keyboard.press('Escape');

	await loginAs('staff');
	await page.goto('/dash/cal/cancelled');
	await expect(rows).toHaveCount(2);
	await page.getByRole('button', { name: 'Date & time' }).click();
	await page.getByRole('button', { name: 'Date & time' }).click();
	await rows.first().getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Edit' }).click();
	await expect(page).toHaveURL(/\/dash\/sessions\/sess-cancelled/);
});

test('transfer requests: mentors see theirs, staff see all', async ({ page, loginAs, db }) => {
	await db.query('INSERT INTO transfers SET ?', {
		oldMentor: U.staff.id,
		newMentor: U.dev.id,
		sessionId: S.past.id
	});
	await loginAs('mentor');
	await page.goto('/dash/cal/transfer_requests');
	const rows = page.locator('tbody tr');
	await expect(rows).toHaveCount(1);
	await expect(rows.first()).toContainText('Mary Mentor');
	await expect(rows.first().getByRole('link', { name: 'Mary Mentor' })).toHaveCount(0);
	await rows.first().getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Copy session ID' }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(S.transfer.id);
	await page.keyboard.press('Escape');
	await rows.first().getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Accept/Decline' }).click();
	await expect(page).toHaveURL(new RegExp(`/dash/sessions/${S.transfer.id}`));

	await loginAs('staff');
	await page.goto('/dash/cal/transfer_requests');
	await expect(rows).toHaveCount(2);
	await page.getByRole('button', { name: 'Date & time' }).click();
});

test('students are kept out of calendar pages', async ({ page, loginAs, pageData }) => {
	await loginAs('student');
	for (const p of ['/dash/cal', '/dash/cal/cancelled', '/dash/cal/transfer_requests']) {
		const d = await pageData(p);
		expect(d.redirect).toBe('/schedule');
	}
	await page.goto('/dash/cal');
	await expect(page).toHaveURL(/\/schedule$/);
});

// Bug: the Color by and View dropdown triggers wrap a <button> in a <button>.
test('calendar header has no nested buttons', async ({ page, loginAs }) => {
	test.fail();
	await open(page, 'mentor', loginAs);
	await expect(page.locator('[data-dropdown-menu-trigger]').first()).toBeVisible();
	await expect(page.locator('button button')).toHaveCount(0);
});
