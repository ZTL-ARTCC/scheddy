import { test, expect, U } from './fixtures';
import { DEV_CID } from './env';
import { DateTime } from 'luxon';

const home = (swapped: boolean) => (swapped ? '/availability' : '/schedule');

test('logged out: landing page offers VATSIM login', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByText('Test ARTCC - Scheddy')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Login with VATSIM' })).toBeVisible();
});

test('login through VATSIM creates the user and lands on the home view', async ({
	page,
	db,
	mock,
	swapped
}) => {
	await mock({ cid: 1234567, vatusa: { fname: 'Newly', lname: 'Created', rating: 3 } });
	await page.goto('/');
	await page.getByRole('link', { name: 'Login with VATSIM' }).click();
	await expect(page).toHaveURL(new RegExp(home(swapped)));
	// dev mode (the "on" server) swaps in the configured CID
	const cid = swapped ? DEV_CID : 1234567;
	const [[user]] = (await db.query('SELECT * FROM user WHERE id=?', [cid])) as any;
	expect(user).toMatchObject({
		firstName: 'Newly',
		lastName: 'Created',
		rating: 3,
		role: 10,
		isVisitor: 0
	});
	const [tokens] = (await db.query('SELECT * FROM userToken WHERE user=?', [cid])) as any;
	expect(tokens.length).toBeGreaterThanOrEqual(1);
});

test('logged-in users are redirected from the landing page', async ({ page, loginAs, swapped }) => {
	await loginAs('student');
	await page.goto('/');
	await expect(page).toHaveURL(new RegExp(home(swapped)));
});

test('invalid or orphaned tokens are treated as logged out', async ({
	page,
	context,
	baseURL,
	db
}) => {
	await context.addCookies([{ name: 'scheddy_token', value: 'nope', url: baseURL! }]);
	await page.goto('/');
	await expect(page.getByRole('link', { name: 'Login with VATSIM' })).toBeVisible();

	await db.query('SET FOREIGN_KEY_CHECKS=0');
	await db.query("INSERT INTO userToken (id, user) VALUES ('orphan', 999)");
	await db.query('SET FOREIGN_KEY_CHECKS=1');
	await context.addCookies([{ name: 'scheddy_token', value: 'orphan', url: baseURL! }]);
	await page.goto('/');
	await expect(page.getByRole('link', { name: 'Login with VATSIM' })).toBeVisible();
	await page.goto('/my_sessions');
	await expect(page).toHaveURL(/\/$/);
});

test('authed pages redirect to the landing page without a session', async ({ page }) => {
	for (const path of ['/schedule', '/my_sessions', '/dash', '/dash/cal']) {
		await page.goto(path);
		await expect(page).toHaveURL(/localhost:\d+\/$/);
	}
});

test.describe('callback errors', () => {
	const errorText = async (page: import('@playwright/test').Page, text: string) => {
		await expect(page.getByText('Something went wrong :(')).toBeVisible();
		await expect(page.getByText(text)).toBeVisible();
	};

	test('VATSIM error parameters are shown', async ({ page }) => {
		await page.goto('/callback?error=access_denied&error_description=d&message=You%20said%20no');
		await errorText(page, 'You said no (error code: access_denied)');
		await page.getByRole('link', { name: 'Try again' }).click();
		await expect(page).toHaveURL(/\/$/);
	});

	test('missing auth code', async ({ page }) => {
		await page.goto('/callback');
		await errorText(page, 'no_auth_code');
	});

	test('token exchange failure', async ({ page, mock }) => {
		await mock({ tokenStatus: 400 });
		await page.goto('/callback?code=x');
		await errorText(page, 'The code was rejected (error code: invalid_grant)');
	});

	test('VATSIM user data failure', async ({ page, mock }) => {
		await mock({ userStatus: 500 });
		await page.goto('/callback?code=x');
		await errorText(page, 'user_data_failed');
	});

	test('VATUSA failure', async ({ page, mock }) => {
		await mock({ vatusaStatus: 500 });
		await page.goto('/callback?code=x');
		await errorText(page, 'vatusa_data_failed');
	});

	test('not a member of the facility', async ({ page, mock }) => {
		await mock({ vatusa: { facility: 'ZXX', roles: [{ facility: 'ZTL', role: 'NOPE' }] } });
		await page.goto('/callback?code=x');
		await errorText(page, 'not_a_student');
	});
});

test.describe('roles from VATUSA', () => {
	const cases = [
		{
			name: 'visitor',
			vatusa: { facility: 'ZXX', visiting_facilities: [{ facility: 'ZJX' }, { facility: 'ZTL' }] },
			role: 10,
			isVisitor: 1
		},
		{
			name: 'webmaster',
			vatusa: {
				roles: [
					{ facility: 'ZTL', role: 'WM' },
					{ facility: 'ZTL', role: 'MTR' }
				]
			},
			role: 40
		},
		{ name: 'ATM', vatusa: { roles: [{ facility: 'ZTL', role: 'ATM' }] }, role: 30 },
		{ name: 'DATM', vatusa: { roles: [{ facility: 'ZTL', role: 'DATM' }] }, role: 30 },
		{ name: 'TA', vatusa: { roles: [{ facility: 'ZTL', role: 'TA' }] }, role: 30 },
		{
			name: 'instructor',
			vatusa: {
				roles: [
					{ facility: 'ZTL', role: 'INS' },
					{ facility: 'ZAU', role: 'ATM' }
				]
			},
			role: 20
		},
		{ name: 'mentor', vatusa: { roles: [{ facility: 'ZTL', role: 'MTR' }] }, role: 20 }
	];
	for (const c of cases) {
		test(c.name, async ({ page, db, mock, swapped }) => {
			test.skip(swapped, 'dev mode pins the CID; role mapping is mode-independent');
			await mock({ cid: 7654321, vatusa: c.vatusa });
			await page.goto('/callback?code=x');
			await expect(page).toHaveURL(/\/schedule|\/dash/);
			const [[user]] = (await db.query('SELECT role, isVisitor FROM user WHERE id=7654321')) as any;
			expect(user.role).toBe(c.role);
			expect(user.isVisitor).toBe(c.isVisitor ?? 0);
		});
	}
});

test('existing users are updated on login, keeping their override', async ({
	page,
	db,
	mock,
	swapped
}) => {
	const cid = swapped ? DEV_CID : U.override.id;
	await db.query('UPDATE user SET roleOverride=30 WHERE id=?', [cid]);
	await mock({ cid, vatusa: { fname: 'Renamed', rating: 4 } });
	await page.goto('/callback?code=x');
	await expect(page).toHaveURL(new RegExp(home(swapped)));
	const [[user]] = (await db.query('SELECT firstName, rating, roleOverride FROM user WHERE id=?', [
		cid
	])) as any;
	expect(user).toMatchObject({ firstName: 'Renamed', rating: 4, roleOverride: 30 });
});

test('students are kept out of the dashboard', async ({ page, loginAs, swapped }) => {
	await loginAs('student');
	await page.goto('/dash');
	await expect(page).toHaveURL(new RegExp(home(swapped)));
});

test('role override grants staff access', async ({ page, loginAs }) => {
	await loginAs('override');
	await page.goto('/dash');
	await expect(page.getByText('Good', { exact: false })).toBeVisible();
	await expect(page.getByRole('link', { name: 'User Management' })).toBeVisible();
});

test('log out from the dashboard menu', async ({ page, loginAs, context }) => {
	await loginAs('mentor');
	await page.goto('/dash');
	await page.getByRole('button', { name: /Mike Mentor/ }).click();
	await page.getByRole('menuitem', { name: 'Log out' }).click();
	await expect(page.getByRole('link', { name: 'Login with VATSIM' })).toBeVisible();
	expect((await context.cookies()).find((c) => c.name === 'scheddy_token')?.value ?? '').toBe('');
});

test('theme switcher', async ({ page, loginAs }) => {
	await loginAs('mentor');
	await page.goto('/dash');
	for (const mode of ['Dark', 'Light', /System/]) {
		await page.getByRole('button', { name: /Mike Mentor/ }).click();
		await page.getByRole('menuitem', { name: 'Theme' }).hover();
		await page.getByRole('menuitem', { name: mode, exact: typeof mode === 'string' }).click();
	}
	await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('dashboard greeting follows the time of day', async ({ page, loginAs }) => {
	await loginAs('mentor');
	for (const [hour, word] of [
		[9, 'morning'],
		[14, 'afternoon'],
		[20, 'evening']
	] as const) {
		await page.clock.setFixedTime(
			DateTime.fromObject(
				{ year: 2030, month: 1, day: 1, hour },
				{ zone: 'America/New_York' }
			).toJSDate()
		);
		await page.goto('/dash');
		await expect(page.getByRole('heading', { name: `Good ${word}, Mike` })).toBeVisible();
	}
});

test('dashboard counts', async ({ page, loginAs }) => {
	await loginAs('mentor');
	await page.goto('/dash');
	const card = (title: string) => page.locator('div.grid > *').filter({ hasText: title });
	await expect(card('Your upcoming sessions')).toContainText('2');
	await expect(card('Facility total upcoming sessions')).toContainText('3');
	await expect(card('Pending session transfer requests')).toContainText('1');
});

test('utility pages render', async ({ page }) => {
	await page.goto('/status');
	await expect(page.getByText('Online!')).toBeVisible();
	await page.goto('/breakpoint');
	await expect(page.getByText('Current breakpoint')).toBeVisible();
});
