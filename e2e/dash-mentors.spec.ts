import { test, expect, U, T, availability, onlyOff, isoDay as day } from './fixtures';

test.describe('mentor list', () => {
	test.beforeEach(({ swapped }) => onlyOff(swapped));

	test('staff see mentors with badges and actions', async ({ page, loginAs, db }) => {
		await db.query('UPDATE user SET isVisitor=1 WHERE id=?', [U.mentor2.id]);
		await db.query('UPDATE user SET mentorAvailability=? WHERE id=?', [
			availability().replace(/"available":true/g, '"available":false'),
			U.staff.id
		]);
		await loginAs('staff');
		await page.goto('/dash/mentors');
		const row = (name: string) => page.locator('tbody tr').filter({ hasText: name });
		await expect(row('Mike Mentor')).not.toContainText('No Availability Set');
		await expect(row('Mary Mentor')).toContainText('Visitor');
		await expect(row('Mary Mentor')).toContainText('No Availability Set');
		await expect(row('Stan Staff')).toContainText('No Availability Set');
		await expect(row('Otto Override')).toBeVisible();
		await expect(row('Sam Student')).toHaveCount(0);

		await row('Mike Mentor').getByRole('button', { name: 'Open menu' }).click();
		await page.getByRole('menuitem', { name: 'Copy CID' }).click();
		await expect(page.getByText('Copied CID to clipboard!')).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(String(U.mentor.id));
		await row('Mike Mentor').getByRole('button', { name: 'Open menu' }).click();
		await page.getByRole('menuitem', { name: 'View/Edit' }).click();
		await expect(page).toHaveURL(new RegExp(`/dash/mentors/${U.mentor.id}$`));
	});

	test('mentors cannot list mentors', async ({ page, loginAs }) => {
		await loginAs('mentor');
		await page.goto('/dash/mentors');
		await expect(page).toHaveURL(/\/schedule$/);
	});
});

test.describe('mentor page', () => {
	test('own page: sessions, availability, types; old overrides are pruned', async ({
		page,
		loginAs,
		db,
		swapped
	}) => {
		const exceptions = {
			[day(-5)]: {
				available: true,
				start: { hour: 1, minute: 0 },
				end: { hour: 2, minute: 0 },
				extraRecords: []
			},
			[day(6)]: {
				available: true,
				start: { hour: 9, minute: 0 },
				end: { hour: 10, minute: 0 },
				extraRecords: [{ start: { hour: 11, minute: 0 }, end: { hour: 12, minute: 0 } }]
			},
			[day(5)]: {
				available: false,
				start: { hour: 0, minute: 0 },
				end: { hour: 0, minute: 0 },
				extraRecords: []
			}
		};
		await db.query('UPDATE user SET mentorAvailability=? WHERE id=?', [
			availability(exceptions),
			U.mentor.id
		]);
		await loginAs('mentor');
		await page.goto(`/dash/mentors/${U.mentor.id}`);
		await expect(page.getByRole('heading', { name: 'Mike Mentor' })).toBeVisible();
		await expect(page.getByText('Timezone: UTC')).toBeVisible();
		const rows = page.locator('tbody tr');
		await expect(rows).toHaveCount(2);
		await expect(rows.first()).toContainText('Olive Observer');
		await page.getByRole('button', { name: 'Date & time' }).click();
		await page.getByRole('button', { name: 'Date & time' }).click();
		await rows.first().getByRole('button', { name: 'Open menu' }).click();
		await page.getByRole('menuitem', { name: 'Copy session ID' }).click();
		await expect(page.getByText('Copied session ID to clipboard.')).toBeVisible();
		await rows.first().getByRole('button', { name: 'Open menu' }).click();
		await page.getByRole('menuitem', { name: 'Edit' }).click();
		await expect(page).toHaveURL(/\/dash\/sessions\/sess-/);
		await page.goBack();

		const desktop = page.locator('div.hidden.md\\:flex');
		await expect(desktop.getByText(day(6))).toBeVisible();
		await expect(desktop.getByText(day(5))).toBeVisible();
		await expect(desktop.getByText(day(-5))).toHaveCount(0);
		const [[m]] = (await db.query('SELECT mentorAvailability a FROM user WHERE id=?', [
			U.mentor.id
		])) as any;
		expect(Object.keys(JSON.parse(m.a).exceptions).sort()).toEqual([day(5), day(6)]);

		await expect(page.getByText('Ground').first()).toBeVisible();
		await expect(page.getByRole('link', { name: 'Update allowed types →' })).toHaveCount(0);
		await expect(page.getByText('Bookable By Students')).toHaveCount(swapped ? 0 : 1);
		await page.getByRole('link', { name: 'Update availability →' }).click();
		await expect(page).toHaveURL(new RegExp(`/dash/mentors/${U.mentor.id}/availability$`));
	});

	test('the mobile layout shows availability in tabs', async ({ page, loginAs }) => {
		await page.setViewportSize({ width: 400, height: 900 });
		await loginAs('mentor');
		await page.goto(`/dash/mentors/${U.mentor.id}`);
		await page.getByRole('tab', { name: 'Specific Date Availability' }).click();
		await expect(page.getByRole('tabpanel')).toBeVisible();
		await page.goto(`/dash/mentors/${U.mentor.id}/availability`);
		await page.getByRole('tab', { name: 'Specific Date Availability' }).click();
		await expect(
			page.getByRole('button', { name: 'Add override →' }).filter({ visible: true })
		).toBeVisible();
	});

	test('a mentor with nothing set', async ({ page, loginAs, db, swapped }) => {
		await db.query(
			'UPDATE user SET timezone=NULL, allowedSessionTypes=NULL, bookableSessionTypes=NULL WHERE id=?',
			[U.mentor2.id]
		);
		await loginAs('staff');
		await page.goto(`/dash/mentors/${U.mentor2.id}`);
		await expect(page.getByText('Timezone: Not set')).toBeVisible();
		await expect(page.getByText('No availability set at this time')).toBeVisible();
		await expect(page.getByText('This mentor is not able to teach any sessions.')).toBeVisible();
		if (!swapped)
			await expect(
				page.getByText('This mentor is not able to be booked for any sessions.')
			).toBeVisible();
		await db.query(
			"UPDATE user SET allowedSessionTypes='[]', bookableSessionTypes='[]', mentorAvailability=? WHERE id=?",
			[
				availability({
					[day(3)]: {
						available: true,
						start: { hour: 1, minute: 0 },
						end: { hour: 2, minute: 0 },
						extraRecords: null
					}
				}),
				U.mentor2.id
			]
		);
		await page.reload();
		await expect(page.getByText('This mentor is not able to teach any sessions.')).toBeVisible();
		if (!swapped)
			await expect(
				page.getByText('This mentor is not able to be booked for any sessions.')
			).toBeVisible();
	});

	test('access rules', async ({ page, loginAs, action }) => {
		await loginAs('mentor');
		await page.goto(`/dash/mentors/${U.mentor2.id}`);
		await expect(page).toHaveURL(/\/schedule$/);
		await page.goto(`/dash/mentors/${U.mentor2.id}/availability`);
		await expect(page).toHaveURL(/\/schedule$/);
		expect(
			(await action(`/dash/mentors/${U.mentor2.id}/availability`, { timezone: 'UTC' })).status
		).toBe(403);

		await loginAs('staff');
		await page.goto('/dash/mentors/1');
		await expect(page).toHaveURL(/\/dash$/);
		await page.goto('/dash/mentors/1/availability');
		await expect(page).toHaveURL(/\/dash$/);
		await page.goto(`/dash/mentors/${U.mentor.id}/availability`);
		await expect(
			page
				.getByRole('navigation', { name: 'breadcrumb' })
				.getByRole('link', { name: 'Mike Mentor' })
		).toBeVisible();
	});
});

test.describe('session type permissions', () => {
	test.beforeEach(({ swapped }) => onlyOff(swapped));

	test('staff update allowed types', async ({ page, loginAs, db }) => {
		await loginAs('staff');
		await page.goto(`/dash/mentors/${U.mentor.id}`);
		await page.getByRole('link', { name: 'Update allowed types →' }).click();
		await expect(
			page.getByRole('heading', { name: 'Editing allowed session types - Mike Mentor' })
		).toBeVisible();
		await page.getByRole('switch', { name: 'Approach' }).click();
		await page.getByRole('switch', { name: 'Center OTS' }).click();
		await page.getByRole('button', { name: 'Update' }).click();
		await expect(page.getByText('Allowed types updated successfully!')).toBeVisible();
		await expect(page).toHaveURL(new RegExp(`/dash/mentors/${U.mentor.id}$`));
		const [[m]] = (await db.query('SELECT allowedSessionTypes a FROM user WHERE id=?', [
			U.mentor.id
		])) as any;
		expect(JSON.parse(m.a).sort()).toEqual([T.gnd.id, T.ots.id, T.twr.id].sort());
	});

	test('staff update bookable types (only from allowed types)', async ({ page, loginAs, db }) => {
		await db.query('UPDATE user SET allowedSessionTypes=? WHERE id=?', [
			JSON.stringify([T.gnd.id, T.twr.id]),
			U.mentor.id
		]);
		await loginAs('staff');
		await page.goto(`/dash/mentors/${U.mentor.id}`);
		await page.getByRole('link', { name: 'Update bookable types →' }).click();
		await expect(page.getByRole('switch')).toHaveCount(2);
		await page.getByRole('switch', { name: 'Tower' }).click();
		await page.getByRole('button', { name: 'Update' }).click();
		await expect(page.getByText(/types updated successfully/)).toBeVisible();
		const [[m]] = (await db.query('SELECT bookableSessionTypes b FROM user WHERE id=?', [
			U.mentor.id
		])) as any;
		expect(JSON.parse(m.b)).toEqual([T.gnd.id]);
	});

	test('a mentor with no bookable types yet starts with all off', async ({ page, loginAs, db }) => {
		await db.query('UPDATE user SET bookableSessionTypes=NULL WHERE id=?', [U.mentor2.id]);
		await loginAs('staff');
		await page.goto(`/dash/mentors/${U.mentor2.id}/types/bookable_types`);
		await expect(page.getByRole('switch', { checked: true })).toHaveCount(0);
		await page.goto(`/dash/mentors/${U.mentor2.id}/types/allowed_types`);
		await expect(page.getByRole('switch', { checked: true })).toHaveCount(3);
	});

	// Bug: inArray(sessionTypes.id, null) produces invalid SQL when allowedSessionTypes is NULL.
	test('bookable types page works for a mentor with no allowed types', async ({
		page,
		loginAs,
		db
	}) => {
		test.fail();
		await db.query('UPDATE user SET allowedSessionTypes=NULL WHERE id=?', [U.mentor2.id]);
		await loginAs('staff');
		expect((await page.goto(`/dash/mentors/${U.mentor2.id}/types/bookable_types`))!.status()).toBe(
			200
		);
	});

	test('non-staff are refused; unknown users and bad input handled', async ({
		page,
		loginAs,
		action
	}) => {
		for (const kind of ['allowed_types', 'bookable_types']) {
			await loginAs('mentor');
			await page.goto(`/dash/mentors/${U.mentor.id}/types/${kind}`);
			await expect(page).toHaveURL(/\/schedule$/);
			expect(
				(
					await action(`/dash/mentors/${U.mentor.id}/types/${kind}`, {
						allowed: { [T.gnd.id]: true },
						bookable: { [T.gnd.id]: true }
					})
				).status
			).toBe(403);
			await loginAs('staff');
			await page.goto(`/dash/mentors/1/types/${kind}`);
			await expect(page).toHaveURL(/\/dash$/);
			expect(
				(await action(`/dash/mentors/${U.mentor.id}/types/${kind}`, { allowed: [1] })).status
			).toBe(400);
		}
	});
});
