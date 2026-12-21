import { test, expect, T, S, onlyOff } from './fixtures';

test.beforeEach(({ swapped }) => onlyOff(swapped));

test('list is grouped by category, then order', async ({ page, loginAs }) => {
	await loginAs('staff');
	await page.goto('/dash/types');
	const names = await page.locator('tbody tr td:nth-child(2)').allTextContents();
	expect(names.map((n) => n.trim())).toEqual(['Ground', 'Tower', 'Approach', 'Center OTS']);
	const ots = page.locator('tbody tr').filter({ hasText: 'Center OTS' });
	await expect(ots).toContainText('Student 3 (S3)');
	await expect(ots).toContainText('No');
	await ots.getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Copy ID' }).click();
	await expect(page.getByText('Copied ID to clipboard!')).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(T.ots.id);
});

test('ties in category and order sort by name', async ({ page, loginAs, db }) => {
	await db.query("UPDATE sessionType SET category='Same', `order`=1");
	await loginAs('staff');
	await page.goto('/dash/types');
	const names = await page.locator('tbody tr td:nth-child(2)').allTextContents();
	expect(names.map((n) => n.trim())).toEqual(['Approach', 'Center OTS', 'Ground', 'Tower']);
});

test('add a session type', async ({ page, loginAs, db }) => {
	await loginAs('staff');
	await page.goto('/dash/types');
	await page.getByRole('link', { name: /Add/ }).click();
	await expect(page).toHaveURL(/\/dash\/types\/add$/);
	await page.getByLabel('Name').fill('Clearance');
	await page.getByLabel('Category').fill('Minor Fields');
	await page.getByLabel('Length (Minutes)').fill('45');
	await page.getByLabel('Ordering (lowest first)').fill('0');
	await page.getByRole('button', { name: 'Required Rating' }).click();
	await page.getByRole('option', { name: 'Observer (OBS)' }).click();
	await page.getByRole('checkbox', { name: 'Bookable' }).click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Session type added!')).toBeVisible();
	await expect(page).toHaveURL(/\/dash\/types$/);
	const [[row]] = (await db.query("SELECT * FROM sessionType WHERE name='Clearance'")) as any;
	expect(row).toMatchObject({
		category: 'Minor Fields',
		length: 45,
		order: 0,
		rating: 1,
		bookable: 0
	});
});

test('edit a session type', async ({ page, loginAs, db }) => {
	await loginAs('staff');
	await page.goto('/dash/types');
	await page
		.locator('tbody tr')
		.filter({ hasText: 'Tower' })
		.getByRole('button', { name: 'Open menu' })
		.click();
	await page.getByRole('menuitem', { name: 'Edit' }).click();
	await expect(page.getByLabel('Name')).toHaveValue('Tower');
	await page.getByLabel('Length (Minutes)').fill('75');
	await page.getByRole('button', { name: 'Required Rating' }).click();
	await page.getByRole('option', { name: 'Any (SUS or higher)' }).click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Session type updated!')).toBeVisible();
	const [[row]] = (await db.query('SELECT length, rating FROM sessionType WHERE id=?', [
		T.twr.id
	])) as any;
	expect(row).toMatchObject({ length: 75, rating: 0 });
});

test('remove a session type and its sessions', async ({ page, loginAs, db }) => {
	await loginAs('staff');
	await page.goto('/dash/types');
	await page
		.locator('tbody tr')
		.filter({ hasText: 'Tower' })
		.getByRole('button', { name: 'Open menu' })
		.click();
	await page.getByRole('menuitem', { name: 'Remove' }).click();
	await expect(page.getByRole('heading', { name: 'Are you sure?' })).toBeVisible();
	await page.getByRole('button', { name: 'Nevermind' }).click();
	await expect(page).toHaveURL(/\/dash\/types$/);
	await page.goto(`/dash/types/delete/${T.twr.id}`);
	await page
		.getByRole('button', { name: /Remove|Delete|sure/ })
		.last()
		.click();
	await expect(page.getByText('Session type removed!')).toBeVisible();
	const [types] = (await db.query('SELECT id FROM sessionType WHERE id=?', [T.twr.id])) as any;
	expect(types).toHaveLength(0);
	const [sess] = (await db.query('SELECT id FROM session WHERE id IN (?)', [
		[S.upcoming.id, S.past.id]
	])) as any;
	expect(sess).toHaveLength(0);
});

test('non-staff are refused everywhere; invalid input rejected', async ({
	page,
	loginAs,
	action
}) => {
	await loginAs('mentor');
	for (const p of [
		'/dash/types',
		'/dash/types/add',
		`/dash/types/edit/${T.twr.id}`,
		`/dash/types/delete/${T.twr.id}`
	]) {
		await page.goto(p);
		await expect(page).toHaveURL(/\/schedule$/);
	}
	const t = { name: 'X', category: 'Y', length: '30', rating: '1', order: '1' };
	expect((await action('/dash/types/add', t)).type).toBe('redirect');
	expect((await action(`/dash/types/edit/${T.twr.id}`, t)).type).toBe('redirect');
	expect((await action(`/dash/types/delete/${T.twr.id}`)).type).toBe('redirect');
	await loginAs('staff');
	expect((await action('/dash/types/add', { ...t, length: 'abc' })).status).toBe(400);
	expect((await action(`/dash/types/edit/${T.twr.id}`, { ...t, length: 'abc' })).status).toBe(400);
});
