import { test, expect, U, onlyOff, pickUser } from './fixtures';

test.beforeEach(({ swapped }) => onlyOff(swapped));

test('role overrides: list, edit, add', async ({ page, loginAs, db }) => {
	await loginAs('staff');
	await page.goto('/dash/users');
	const rows = page.locator('tbody tr');
	await expect(rows).toHaveCount(1);
	await expect(rows.first()).toContainText('Otto Override');
	await expect(rows.first()).toContainText('Facility Staff');

	await rows.first().getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Copy CID' }).click();
	await expect(page.getByText('Copied CID to clipboard!')).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(String(U.override.id));

	await rows.first().getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Edit' }).click();
	await expect(page).toHaveURL(/\/dash\/users\/set\?id=1000005&roleOverride=30/);
	await expect(page.getByRole('combobox', { name: 'User' })).toContainText(
		'Otto Override (1000005)'
	);
	await page.getByRole('button', { name: 'Role Override' }).click();
	await page.getByRole('option', { name: 'Developer' }).click();
	await page
		.getByRole('button', { name: /Save|Set|Submit/ })
		.last()
		.click();
	await expect(page.getByText('Role override set successfully!')).toBeVisible();
	await expect(page).toHaveURL(/\/dash\/users$/);
	let [[row]] = (await db.query('SELECT roleOverride FROM user WHERE id=?', [
		U.override.id
	])) as any;
	expect(row.roleOverride).toBe(40);

	await page.getByRole('link', { name: /Add/ }).click();
	await pickUser(page, 'User', 'Sam', /Sam Student/);
	await page.getByRole('button', { name: 'Role Override' }).click();
	await page.getByRole('option', { name: 'Training Staff' }).click();
	await page
		.getByRole('button', { name: /Save|Set|Submit/ })
		.last()
		.click();
	await expect(page.getByText('Role override set successfully!')).toBeVisible();
	await expect(rows).toHaveCount(2);
	[[row]] = (await db.query('SELECT roleOverride FROM user WHERE id=?', [U.student.id])) as any;
	expect(row.roleOverride).toBe(20);
});

// Bug: the Remove menu item has no handler; the `remove` action is unreachable from the UI.
test('role overrides: remove from the list', async ({ page, loginAs, db }) => {
	test.fail();
	await loginAs('staff');
	await page.goto('/dash/users');
	await page.locator('tbody tr').first().getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Remove' }).click();
	await expect(page.locator('tbody tr')).toHaveCount(0);
	const [[row]] = (await db.query('SELECT roleOverride FROM user WHERE id=?', [
		U.override.id
	])) as any;
	expect(row.roleOverride).toBe(0);
});

test('role overrides: remove action', async ({ loginAs, db, action }) => {
	await loginAs('staff');
	await action('/dash/users?/remove', { id: String(U.override.id) });
	const [[row]] = (await db.query('SELECT roleOverride FROM user WHERE id=?', [
		U.override.id
	])) as any;
	expect(row.roleOverride).toBe(0);
});

test('blocked users: add and remove', async ({ page, loginAs, db }) => {
	await loginAs('staff');
	await page.goto('/dash/users/blocked');
	const rows = page.locator('tbody tr');
	await expect(rows).toHaveCount(1);
	await expect(rows.first()).toContainText('Bea Blocked');

	await page.getByRole('button', { name: 'Add Blocked User' }).click();
	await page.getByPlaceholder('CID').fill(String(U.student.id));
	await page
		.getByRole('dialog')
		.getByRole('button')
		.filter({ hasText: /Add|Block|Save/ })
		.first()
		.click();
	await expect(page.getByText('Added block!')).toBeVisible();
	await expect(rows).toHaveCount(2);
	let [[row]] = (await db.query('SELECT allowBookings FROM user WHERE id=?', [
		U.student.id
	])) as any;
	expect(row.allowBookings).toBe(0);

	const bea = rows.filter({ hasText: 'Bea Blocked' });
	await bea.getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Copy CID' }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(String(U.blocked.id));
	await bea.getByRole('button', { name: 'Open menu' }).click();
	await page.getByRole('menuitem', { name: 'Remove' }).click();
	await expect(page.getByText('Removed block!')).toBeVisible();
	await expect(rows).toHaveCount(1);
	[[row]] = (await db.query('SELECT allowBookings FROM user WHERE id=?', [U.blocked.id])) as any;
	expect(row.allowBookings).toBe(1);
});

test('resync a user from VATUSA', async ({ page, loginAs, db, mock }) => {
	await mock({ vatusa: { roles: [{ facility: 'ZTL', role: 'MTR' }] } });
	await loginAs('staff');
	await page.goto('/dash/users/resync');
	await pickUser(page, 'User', 'Sam', /Sam Student/);
	await page
		.getByRole('button', { name: /Resync|Sync|Save|Submit/ })
		.last()
		.click();
	await expect(page.getByText("The user's role has been updated.")).toBeVisible();
	const [[row]] = (await db.query('SELECT role FROM user WHERE id=?', [U.student.id])) as any;
	expect(row.role).toBe(20);
});

test('resync reports VATUSA failures', async ({ page, loginAs, mock }) => {
	await mock({ vatusaStatus: 500 });
	await loginAs('staff');
	await page.goto('/dash/users/resync');
	await pickUser(page, 'User', 'Sam', /Sam Student/);
	await page
		.getByRole('button', { name: /Resync|Sync|Save|Submit/ })
		.last()
		.click();
	await expect(page.getByText('Failed to load user data from VATUSA.')).toBeVisible();
});

test('non-staff are refused; invalid input rejected', async ({ page, loginAs, action }) => {
	await loginAs('mentor');
	for (const p of ['/dash/users', '/dash/users/set', '/dash/users/blocked', '/dash/users/resync']) {
		await page.goto(p);
		await expect(page).toHaveURL(/\/schedule$/);
	}
	expect((await action('/dash/users?/remove', { id: '1' })).status).toBe(403);
	expect((await action('/dash/users/blocked?/add', { id: '1' })).status).toBe(403);
	expect((await action('/dash/users/blocked?/remove', { id: '1' })).status).toBe(403);
	expect((await action('/dash/users/set', { id: '1', roleOverride: '40' })).type).toBe('redirect');
	expect((await action('/dash/users/resync', { id: '1' })).type).toBe('redirect');
	await loginAs('staff');
	expect((await action('/dash/users/set', { id: 'x', roleOverride: '1' })).status).toBe(400);
	expect((await action('/dash/users/resync', { id: 'x' })).status).toBe(400);
});
