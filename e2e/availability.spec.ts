import { test, expect, U, onlyOn } from './fixtures';
import type { Page } from '@playwright/test';
import { DateTime } from 'luxon';

const pathFor = (swapped: boolean, id: number) =>
	swapped ? '/availability' : `/dash/mentors/${id}/availability`;

async function editAll(page: Page) {
	await page.getByRole('button', { name: 'Timezone' }).click();
	await page.getByRole('option', { name: /^Europe\/Berlin/ }).click();

	const monday = page
		.locator('div.rounded-md.border')
		.filter({ visible: true })
		.filter({ has: page.getByText('Monday', { exact: true }) })
		.first();
	if (!(await monday.getByRole('checkbox').isChecked())) await monday.getByRole('checkbox').click();
	const nums = monday.getByRole('spinbutton');
	await nums.nth(0).fill('9');
	await nums.nth(0).blur();
	await nums.nth(2).fill('17');
	await nums.nth(2).blur();
	await monday.getByRole('button', { name: 'Add Another Slot' }).click();
	await monday.getByRole('button', { name: 'Add Another Slot' }).click();
	await monday.locator('button.bg-destructive:not([disabled])').last().click();

	const sunday = page
		.locator('div.rounded-md.border')
		.filter({ visible: true })
		.filter({ has: page.getByText('Sunday', { exact: true }) })
		.first();
	if (await sunday.getByRole('checkbox').isChecked()) await sunday.getByRole('checkbox').click();

	for (const offset of [3, 2, 4]) {
		await page
			.getByRole('button', { name: /^(Pick a date|[A-Z][a-z]+ \d{1,2}, \d{4})$/ })
			.filter({ visible: true })
			.click();
		const d = DateTime.local().plus({ days: offset });
		if (d.month !== DateTime.local().month)
			await page.getByRole('button', { name: /next/i }).click();
		await page.locator(`[data-bits-day][data-value="${d.toISODate()}"]`).click();
		await page.getByRole('button', { name: 'Add override →' }).filter({ visible: true }).click();
	}
	const dates = [2, 3, 4].map((o) => DateTime.local().plus({ days: o }).toISODate()!);
	const labels = page
		.locator('div.rounded-md.border label')
		.filter({ visible: true })
		.filter({ hasText: /^\d{4}-\d{2}-\d{2}$/ });
	await expect(labels).toHaveText(dates);

	const card = (date: string) =>
		page
			.locator('div.rounded-md.border')
			.filter({ visible: true })
			.filter({ has: page.getByText(date, { exact: true }) });
	await card(dates[0]).getByRole('button', { name: 'Copy Weekday Availability' }).click();
	await card(dates[1]).getByRole('checkbox').click();
	await card(dates[1]).getByRole('spinbutton').nth(0).fill('10');
	await card(dates[1]).getByRole('spinbutton').nth(2).fill('12');
	await card(dates[1]).getByRole('spinbutton').nth(2).blur();
	await card(dates[1]).getByRole('button', { name: 'Add Another Slot' }).click();
	await card(dates[1]).locator('button.bg-destructive:not([disabled])').last().click();
	await card(dates[2]).getByRole('button', { name: 'remove →' }).click();
	await expect(labels).toHaveCount(2);

	await page.getByRole('button', { name: 'Set Availability' }).click();
	return dates;
}

async function checkSaved(db: any, id: number, dates: string[], mondayExtras: number) {
	const [[row]] = (await db.query('SELECT mentorAvailability, timezone FROM user WHERE id=?', [
		id
	])) as any;
	expect(row.timezone).toBe('Europe/Berlin');
	const a = JSON.parse(row.mentorAvailability);
	expect(a.monday).toMatchObject({ available: true, start: { hour: 9 }, end: { hour: 17 } });
	expect(a.monday.extraRecords).toHaveLength(mondayExtras);
	expect(a.sunday.available).toBe(false);
	expect(Object.keys(a.exceptions).sort()).toEqual(dates.slice(0, 2));
	expect(a.exceptions[dates[1]]).toMatchObject({
		available: true,
		start: { hour: 10 },
		end: { hour: 12 }
	});
}

test('mentor edits their availability (weekdays, extra slots, overrides)', async ({
	page,
	loginAs,
	db,
	swapped
}) => {
	await loginAs('mentor');
	await page.goto(pathFor(swapped, U.mentor.id));
	const dates = await editAll(page);
	await expect(page.getByText('Availability updated!')).toBeVisible();
	await expect(page).toHaveURL(
		swapped ? /\/schedule$/ : new RegExp(`/dash/mentors/${U.mentor.id}$`)
	);
	await checkSaved(db, U.mentor.id, dates, 2);
});

test('a student with no availability yet starts from defaults', async ({
	page,
	loginAs,
	db,
	swapped
}) => {
	onlyOn(swapped);
	await loginAs('student');
	await page.goto('/availability');
	await expect(page.getByText('Your availability at Test ARTCC')).toBeVisible();
	await expect(page.getByText('Logged in as Sam Student (Student)')).toBeVisible();
	const dates = await editAll(page);
	await expect(page.getByText('Availability updated!')).toBeVisible();
	await expect(page).toHaveURL(/\/availability$/);
	await checkSaved(db, U.student.id, dates, 1);
});

test('availability form rejects invalid times', async ({ loginAs, action, swapped }) => {
	await loginAs('mentor');
	const day = {
		available: true,
		start: { hour: 99, minute: 0 },
		end: { hour: 1, minute: 0 },
		extraRecords: []
	};
	const days = Object.fromEntries(
		['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].map((d) => [
			d,
			day
		])
	);
	const r = await action(pathFor(swapped, U.mentor.id), {
		timezone: 'UTC',
		...days,
		exceptions: {}
	});
	expect(r.status).toBe(400);
});

test('removing an extra slot removes only that slot', async ({ page, loginAs, swapped }) => {
	test.fail();
	// Bug: the trash button calls extraRecords.splice(i) with no count, dropping every later slot too.
	await loginAs('mentor');
	await page.goto(pathFor(swapped, U.mentor.id));
	const monday = page
		.locator('div.rounded-md.border')
		.filter({ visible: true })
		.filter({ has: page.getByText('Monday', { exact: true }) })
		.first();
	await monday.getByRole('button', { name: 'Add Another Slot' }).click();
	await monday.getByRole('button', { name: 'Add Another Slot' }).click();
	await monday.locator('button.bg-destructive:not([disabled])').first().click();
	await expect(monday.locator('button.bg-destructive:not([disabled])')).toHaveCount(2);
});
