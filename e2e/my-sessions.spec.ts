import { test, expect, U, T, S } from './fixtures';
import { DateTime } from 'luxon';

test('lists upcoming sessions with paging, sorting and actions', async ({
	page,
	loginAs,
	db,
	swapped
}) => {
	for (let i = 0; i < 11; i++)
		await db.query('INSERT INTO session SET ?', {
			id: `sess-many-${i}`,
			mentor: U.mentor2.id,
			student: U.student.id,
			type: T.gnd.id,
			start: DateTime.utc()
				.plus({ days: 20 + i })
				.toISO(),
			timezone: 'UTC'
		});
	await loginAs('student');
	await page.goto('/my_sessions');
	await expect(
		page.getByRole('heading', { name: 'Your Upcoming Sessions as a Student' })
	).toBeVisible();
	const rows = page.locator('tbody tr');
	await expect(rows).toHaveCount(10);
	await expect(rows.first()).toContainText('Mike Mentor');
	await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
	await page.getByRole('button', { name: 'Next' }).click();
	await expect(rows).toHaveCount(2);
	await page.getByRole('button', { name: 'Previous' }).click();
	await page.getByRole('button', { name: 'Date & time' }).click();
	await page.getByRole('button', { name: 'Date & time' }).click();
	await expect(rows.first()).toContainText('Mary Mentor');

	await page.getByRole('button', { name: 'Date & time' }).click();
	const mine = rows.filter({ hasText: 'Mike Mentor' });
	await mine.getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Copy session ID' }).click();
	await expect(page.getByText('Copied session ID to clipboard.')).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(S.upcoming.id);
	await mine.getByRole('button', { name: 'Open menu' }).click();
	await expect(page.getByRole('menuitem', { name: 'Edit' })).toHaveCount(0);
	await page
		.getByRole('menuitem', { name: swapped ? 'Cancel' : 'Cancel/Reschedule', exact: true })
		.getByRole('link')
		.click();
	await expect(page).toHaveURL(new RegExp(`/schedule\\?sessionId=${S.upcoming.id}`));
});

test('mentors are students here; staff also get Edit; empty state', async ({
	page,
	loginAs,
	db
}) => {
	await db.query('INSERT INTO session SET ?', {
		id: 'sess-learn',
		mentor: U.mentor2.id,
		student: U.mentor.id,
		type: T.gnd.id,
		start: DateTime.utc().plus({ days: 5 }).toISO(),
		timezone: 'UTC'
	});
	await db.query('INSERT INTO session SET ?', {
		id: 'sess-staff',
		mentor: U.mentor.id,
		student: U.staff.id,
		type: T.gnd.id,
		start: DateTime.utc().plus({ days: 4 }).toISO(),
		timezone: 'UTC'
	});
	await loginAs('mentor');
	await page.goto('/my_sessions');
	await expect(page.locator('tbody tr')).toHaveCount(1);
	await page.getByRole('button', { name: 'Open menu' }).click();
	await expect(page.getByRole('menuitem', { name: 'Edit' })).toHaveCount(0);
	await page.keyboard.press('Escape');

	await loginAs('staff');
	await page.goto('/my_sessions');
	await page.getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Edit' }).click();
	await expect(page).toHaveURL(/\/dash\/sessions\/sess-staff$/);

	await loginAs('dev');
	await page.goto('/my_sessions');
	await expect(page.getByText('No results.')).toBeVisible();
	await page.getByRole('link', { name: '← Back to Scheduling' }).click();
	await expect(page).toHaveURL(/\/schedule$/);
});
