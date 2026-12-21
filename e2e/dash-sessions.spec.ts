import {
	test,
	expect,
	U,
	T,
	S,
	mailText,
	pickDate,
	pickUser,
	onlyOff,
	isoDay,
	newSessions
} from './fixtures';
import { DateTime } from 'luxon';

test.beforeEach(({ swapped }) => onlyOff(swapped));

// Weekday availability is 12:00-16:00 UTC for the seeded mentor (Monday also 18:00-20:00).

test.describe('create session', () => {
	async function fill(page: any, iso: string, hour: number, minute = 0) {
		await pickDate(page, page.getByRole('button', { name: 'Date' }), iso);
		await page.getByRole('spinbutton').nth(0).fill(String(hour));
		await page.getByRole('spinbutton').nth(0).blur();
		await page.getByRole('spinbutton').nth(1).fill(String(minute));
	}

	// Bug: the Mentor picker only renders for staff, so the form posts mentor=0; the action saves the
	// row, then crashes reading mentor[0].firstName (500, no emails).
	test('mentor creates a session inside their availability', async ({
		page,
		loginAs,
		db,
		mail
	}) => {
		test.fail();
		await loginAs('mentor');
		await page.goto('/dash/sessions/create');
		await expect(page.getByRole('heading', { name: 'Create Session' })).toBeVisible();
		await expect(page.getByRole('combobox', { name: 'Mentor' })).toHaveCount(0);
		const iso = isoDay(5);
		await fill(page, iso, 13);
		await page.getByRole('button', { name: 'Type' }).click();
		await page.getByRole('option', { name: 'Tower (60 minutes)' }).click();
		await pickUser(page, 'Student', 'Sam', /Sam Student \(1000002\)/);
		await page.getByRole('button', { name: 'Create Session' }).click();
		await expect(page.getByText('Session created!')).toBeVisible();
		await expect(page).toHaveURL(/\/dash\/cal$/);
		const [row] = await newSessions(db);
		expect(row).toMatchObject({
			mentor: U.mentor.id,
			student: U.student.id,
			type: T.twr.id,
			createdBy: U.mentor.id,
			timezone: 'UTC'
		});
		expect(DateTime.fromISO(row.start).toUTC().toFormat("yyyy-MM-dd'T'HH:mm")).toBe(`${iso}T13:00`);
		const mails = await mail.wait(2);
		expect(mails.map((m) => m.to[0]).sort()).toEqual(['mentor@example.com', 'student@example.com']);
	});

	test('staff booking inside the mentor availability submits directly', async ({
		page,
		loginAs,
		db,
		mail
	}) => {
		await loginAs('staff');
		await page.goto('/dash/sessions/create');
		await pickUser(page, 'Mentor', 'Mike', /Mike Mentor/);
		const iso = isoDay(5);
		await fill(page, iso, 13);
		await page.getByRole('button', { name: 'Type' }).click();
		await page.getByRole('option', { name: 'Tower (60 minutes)' }).click();
		await pickUser(page, 'Student', 'Sam', /Sam Student \(1000002\)/);
		await page.getByRole('button', { name: 'Create Session' }).click();
		await expect(page.getByText('Session created!')).toBeVisible();
		await expect(page).toHaveURL(/\/dash\/cal$/);
		const [row] = await newSessions(db);
		expect(row).toMatchObject({
			mentor: U.mentor.id,
			student: U.student.id,
			type: T.twr.id,
			createdBy: U.staff.id
		});
		expect(DateTime.fromISO(row.start).toUTC().toFormat("yyyy-MM-dd'T'HH:mm")).toBe(`${iso}T13:00`);
		const mails = await mail.wait(2);
		expect(mails.map((m) => m.to[0]).sort()).toEqual(['mentor@example.com', 'student@example.com']);
	});

	test('outside availability asks for confirmation', async ({ page, loginAs, db }) => {
		await loginAs('staff');
		await page.goto('/dash/sessions/create');
		await pickUser(page, 'Mentor', 'Mike', /Mike Mentor/);
		await fill(page, isoDay(5), 3);
		await pickUser(page, 'Student', '1000002', /Sam Student/);
		await page.getByRole('button', { name: 'Create Session' }).click();
		await expect(
			page.getByText("This session falls outside of this mentor's availability")
		).toBeVisible();
		await page.getByRole('button', { name: 'Nevermind' }).click();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await page.getByRole('button', { name: 'Create Session' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Create Session' }).click();
		await expect(page.getByText('Session created!')).toBeVisible();
		expect(await newSessions(db)).toHaveLength(1);
	});

	test('overlapping an existing session asks for confirmation', async ({ page, loginAs }) => {
		await loginAs('mentor');
		await page.goto('/dash/sessions/create');
		const start = DateTime.fromISO(S.upcoming.start).toUTC();
		await fill(page, start.toISODate()!, start.hour, 30);
		await page.getByRole('button', { name: 'Create Session' }).click();
		await expect(page.getByText('This session falls during an existing session')).toBeVisible();
	});

	test('a date override decides availability', async ({ page, loginAs, db }) => {
		const iso = isoDay(6);
		const exc = {
			[iso]: {
				available: true,
				start: { hour: 2, minute: 0 },
				end: { hour: 5, minute: 0 },
				extraRecords: []
			}
		};
		const [[m]] = (await db.query('SELECT mentorAvailability a FROM user WHERE id=?', [
			U.mentor.id
		])) as any;
		const a = JSON.parse(m.a);
		for (const d of ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'])
			a[d].available = false;
		a.exceptions = exc;
		await db.query('UPDATE user SET mentorAvailability=? WHERE id=?', [
			JSON.stringify(a),
			U.mentor.id
		]);
		await loginAs('staff');
		await page.goto('/dash/sessions/create');
		await pickUser(page, 'Mentor', 'Mike', /Mike Mentor/);
		await fill(page, iso, 3);
		await pickUser(page, 'Student', 'Sam', /Sam Student/);
		await page.getByRole('button', { name: 'Create Session' }).click();
		await expect(page.getByText('Session created!')).toBeVisible();
	});

	test('staff create for another mentor, in another timezone', async ({ page, loginAs, db }) => {
		await loginAs('staff');
		await page.goto('/dash/sessions/create');
		await page.getByRole('button').filter({ hasText: 'UTC' }).first().click();
		await page.getByRole('option', { name: 'America/Chicago' }).click();
		await pickUser(page, 'Mentor', 'Mary', /Mary Mentor/);
		await fill(page, isoDay(4), 10);
		await page.getByRole('button', { name: 'Type' }).click();
		await page.getByRole('option', { name: /Center OTS/ }).click();
		await pickUser(page, 'Student', 'Vic', /Vic Visitor/);
		await page.getByRole('button', { name: 'Create Session' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Create Session' }).click();
		await expect(page.getByText('Session created!')).toBeVisible();
		const [row] = await newSessions(db);
		expect(row).toMatchObject({
			mentor: U.mentor2.id,
			student: U.visitor.id,
			type: T.ots.id,
			timezone: 'America/Chicago',
			createdBy: U.staff.id
		});
	});

	test('mentors only see their allowed types; rating 8+ sees all', async ({
		page,
		loginAs,
		db
	}) => {
		// keep the mentor's own sessions within the allowed types (see the known-bug test below)
		await db.query("UPDATE session SET type='type-gnd' WHERE mentor=?", [U.mentor.id]);
		await db.query('UPDATE user SET allowedSessionTypes=? WHERE id=?', [
			JSON.stringify([T.gnd.id]),
			U.mentor.id
		]);
		await loginAs('mentor');
		await page.goto('/dash/sessions/create');
		await page.getByRole('button', { name: 'Type' }).click();
		await expect(page.getByRole('option')).toHaveText(['Ground (60 minutes)']);
		await db.query('UPDATE user SET rating=8 WHERE id=?', [U.mentor.id]);
		await page.goto('/dash/sessions/create');
		await page.getByRole('button', { name: 'Type' }).click();
		await expect(page.getByRole('option')).toHaveCount(4);
	});

	// Bug: rendering reads typesMap[session.type].length for each of the mentor's sessions.
	test('a mentor whose sessions use a type they may no longer teach can open the page', async ({
		page,
		loginAs,
		db
	}) => {
		test.fail();
		await db.query('UPDATE user SET allowedSessionTypes=? WHERE id=?', [
			JSON.stringify([T.gnd.id]),
			U.mentor.id
		]);
		await loginAs('mentor');
		expect((await page.goto('/dash/sessions/create'))!.status()).toBe(200);
	});

	// Bug: inArray(sessionTypes.id, null) produces invalid SQL when allowedSessionTypes is NULL.
	test('a mentor with no allowed types can still open the page', async ({ page, loginAs, db }) => {
		test.fail();
		await db.query('UPDATE user SET allowedSessionTypes=NULL WHERE id=?', [U.mentor2.id]);
		await loginAs('mentor2');
		const r = await page.goto('/dash/sessions/create');
		expect(r!.status()).toBe(200);
	});

	test('server: mentors cannot book for someone else; invalid input is rejected', async ({
		loginAs,
		db,
		action
	}) => {
		await loginAs('mentor');
		const base = {
			date: isoDay(3),
			hour: 13,
			minute: 0,
			type: T.twr.id,
			mentor: U.mentor2.id,
			student: U.student.id,
			timezone: 'UTC'
		};
		const r = await action('/dash/sessions/create', base);
		expect(r.type).toBe('success');
		expect((await newSessions(db))[0].mentor).toBe(U.mentor.id);
		expect((await action('/dash/sessions/create', { ...base, date: 'not-a-date' })).status).toBe(
			400
		);
		await loginAs('student');
		expect((await action('/dash/sessions/create', base)).type).toBe('redirect');
	});
});

test.describe('session details', () => {
	test('mentor sees details and actions', async ({ page, loginAs }) => {
		await loginAs('mentor');
		await page.goto(`/dash/sessions/${S.upcoming.id}`);
		await expect(page.getByRole('heading', { name: 'Session Information' })).toBeVisible();
		await expect(page.getByText('Sam Student')).toBeVisible();
		await expect(page.getByText('60 minutes')).toBeVisible();
		for (const name of ['Edit', 'Cancel', 'Transfer'])
			await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
		await expect(page.getByText('Created By')).toHaveCount(0);
	});

	test('staff see who created it; past and cancelled sessions', async ({ page, loginAs, db }) => {
		await loginAs('staff');
		await page.goto(`/dash/sessions/${S.past.id}`);
		await expect(page.getByText(/Mike Mentor at /)).toBeVisible();
		await expect(page.getByRole('link', { name: 'Cancel', exact: true })).toHaveCount(0);
		await page.goto(`/dash/sessions/${S.cancelled.id}`);
		await expect(page.getByText('Student: Busy')).toBeVisible();
		await db.query('UPDATE session SET createdBy=NULL, createdAt=NULL WHERE id=?', [S.upcoming.id]);
		await page.goto(`/dash/sessions/${S.upcoming.id}`);
		await expect(page.getByText('Not specified')).toBeVisible();
	});

	test('the student can view their own session without actions', async ({ page, loginAs }) => {
		await loginAs('student');
		await page.goto(`/dash/sessions/${S.upcoming.id}`);
		await expect(page).toHaveURL(/\/schedule$/);
	});

	// Bug: load reads transfer[0].newMentor when there is no transfer (500 instead of a redirect).
	test('unrelated mentors are redirected', async ({ page, loginAs }) => {
		test.fail();
		await loginAs('mentor2');
		await page.goto(`/dash/sessions/${S.upcoming.id}`);
		await expect(page).toHaveURL(/\/schedule$/);
	});

	test('mentors not party to a session or its transfer are redirected', async ({
		page,
		loginAs,
		db
	}) => {
		await db.query('INSERT INTO transfers SET ?', {
			oldMentor: U.mentor.id,
			newMentor: U.staff.id,
			sessionId: S.upcoming.id
		});
		await loginAs('mentor2');
		await page.goto(`/dash/sessions/${S.upcoming.id}`);
		await expect(page).toHaveURL(/\/schedule$/);
	});

	test('incoming transfer: accept', async ({ page, loginAs, db, mail }) => {
		await loginAs('mentor');
		await page.goto(`/dash/sessions/${S.transfer.id}`);
		await page.getByRole('button', { name: 'Accept' }).click();
		await expect(page.getByText('Session accepted successfully!')).toBeVisible();
		const [[row]] = (await db.query('SELECT mentor FROM session WHERE id=?', [
			S.transfer.id
		])) as any;
		expect(row.mentor).toBe(U.mentor.id);
		const [t] = (await db.query('SELECT * FROM transfers')) as any;
		expect(t).toHaveLength(0);
		const mails = await mail.wait(3);
		expect(mails.map((m) => m.to[0]).sort()).toEqual([
			'mentor2@example.com',
			'mentor@example.com',
			'visitor@example.com'
		]);
		expect(mailText(mails.find((m) => m.to[0] === 'mentor2@example.com')!)).toContain('accepted');
	});

	test('incoming transfer: decline', async ({ page, loginAs, db, mail }) => {
		await loginAs('mentor');
		await page.goto(`/dash/sessions/${S.transfer.id}`);
		await page.getByRole('button', { name: 'Decline' }).click();
		await expect(page).toHaveURL(new RegExp(`/dash/mentors/${U.mentor.id}$`));
		await expect(page.getByText('Session declined successfully!')).toBeVisible();
		const [[row]] = (await db.query('SELECT mentor FROM session WHERE id=?', [
			S.transfer.id
		])) as any;
		expect(row.mentor).toBe(U.mentor2.id);
		const [m] = await mail.wait(1);
		expect(mailText(m)).toContain('declined');
	});

	test('outgoing transfer: cancel the request', async ({ page, loginAs, db }) => {
		await loginAs('mentor2');
		await page.goto(`/dash/sessions/${S.transfer.id}`);
		await page.getByRole('button', { name: 'Cancel Transfer Request' }).click();
		await expect(page.getByText('Session transfer request cancelled successfully!')).toBeVisible();
		await expect(page.getByRole('link', { name: 'Transfer' })).toBeVisible();
		const [t] = (await db.query('SELECT * FROM transfers')) as any;
		expect(t).toHaveLength(0);
	});

	test('transfer actions are refused for others', async ({ loginAs, db, action }) => {
		await loginAs('student');
		for (const a of ['accept', 'decline', 'cancel'])
			expect((await action(`/dash/sessions/${S.transfer.id}?/${a}`)).type).toBe('redirect');
		const [t] = (await db.query('SELECT * FROM transfers')) as any;
		expect(t).toHaveLength(1);
	});
});

test.describe('cancel session (mentor)', () => {
	test('with a reason', async ({ page, loginAs, db, mail }) => {
		await loginAs('mentor');
		await page.goto(`/dash/sessions/${S.upcoming.id}`);
		await page.getByRole('link', { name: 'Cancel', exact: true }).click();
		await page.getByPlaceholder('Reason... (optional)').fill('Weather');
		await page.getByRole('button', { name: "Yes, I'm sure" }).click();
		await expect(page).toHaveURL(new RegExp(`/dash/mentors/${U.mentor.id}$`));
		await expect(page.getByText('Session cancelled successfully!')).toBeVisible();
		const [[row]] = (await db.query(
			'SELECT cancelled, cancellationReason r, cancellationUserLevel l FROM session WHERE id=?',
			[S.upcoming.id]
		)) as any;
		expect(row).toMatchObject({ cancelled: 1, r: 'Weather', l: 20 });
		const mails = await mail.wait(2);
		expect(mailText(mails[0])).toContain('Weather');
	});

	test('without a reason, and Nevermind', async ({ page, loginAs, db }) => {
		await loginAs('staff');
		await page.goto(`/dash/sessions/${S.upcoming.id}/cancel`);
		await page.getByRole('button', { name: 'Nevermind' }).click();
		await expect(page).toHaveURL(new RegExp(`/dash/sessions/${S.upcoming.id}$`));
		await page.goto(`/dash/sessions/${S.upcoming.id}/cancel`);
		await page.getByRole('button', { name: "Yes, I'm sure" }).click();
		await expect(page.getByText('Session cancelled successfully!')).toBeVisible();
		const [[row]] = (await db.query(
			'SELECT cancellationReason r, cancellationUserLevel l FROM session WHERE id=?',
			[S.upcoming.id]
		)) as any;
		expect(row).toMatchObject({ r: 'Not Specified', l: 30 });
	});

	test('others are refused', async ({ page, loginAs, action }) => {
		await loginAs('mentor2');
		await page.goto(`/dash/sessions/${S.upcoming.id}/cancel`);
		await expect(page).toHaveURL(/\/schedule$/);
		expect((await action(`/dash/sessions/${S.upcoming.id}/cancel?/cancel`)).type).toBe('redirect');
	});
});

test.describe('edit session', () => {
	test('mentor moves the session and carves it out of their availability', async ({
		page,
		loginAs,
		db
	}) => {
		await loginAs('mentor');
		await page.goto(`/dash/sessions/${S.upcoming.id}/edit`);
		const iso = isoDay(7);
		await pickDate(page, page.getByRole('button', { name: 'Date' }), iso);
		await page.getByRole('spinbutton').nth(0).fill('13');
		await page.getByRole('spinbutton').nth(1).fill('0');
		await page.getByRole('checkbox', { name: 'Add Exception' }).click();
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByText('Session updated!')).toBeVisible();
		await expect(page).toHaveURL(new RegExp(`/dash/sessions/${S.upcoming.id}$`));
		const [[row]] = (await db.query('SELECT start FROM session WHERE id=?', [
			S.upcoming.id
		])) as any;
		expect(DateTime.fromISO(row.start).toUTC().toFormat("yyyy-MM-dd'T'HH:mm")).toBe(`${iso}T13:00`);
		const [[m]] = (await db.query('SELECT mentorAvailability a FROM user WHERE id=?', [
			U.mentor.id
		])) as any;
		expect(Object.keys(JSON.parse(m.a).exceptions)).toHaveLength(1);
	});

	test('staff reassign the mentor and type', async ({ page, loginAs, db }) => {
		await loginAs('staff');
		await page.goto(`/dash/sessions/${S.upcoming.id}/edit`);
		await page.getByRole('button', { name: 'Type' }).click();
		await page.getByRole('option', { name: /Approach/ }).click();
		await pickUser(page, 'Mentor', 'Mary', /Mary Mentor/);
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByText('Session updated!')).toBeVisible();
		const [[row]] = (await db.query('SELECT mentor, type FROM session WHERE id=?', [
			S.upcoming.id
		])) as any;
		expect(row).toMatchObject({ mentor: U.mentor2.id, type: T.app.id });
	});

	test('others are refused; invalid input rejected', async ({ page, loginAs, action }) => {
		await loginAs('mentor2');
		await page.goto(`/dash/sessions/${S.upcoming.id}/edit`);
		await expect(page).toHaveURL(/\/schedule$/);
		expect((await action(`/dash/sessions/${S.upcoming.id}/edit`, { date: 'x' })).type).toBe(
			'redirect'
		);
		await loginAs('mentor');
		expect(
			(
				await action(`/dash/sessions/${S.upcoming.id}/edit`, {
					date: 'not-a-date',
					hour: 1,
					minute: 0,
					type: T.twr.id,
					mentor: U.mentor.id,
					addException: false
				})
			).status
		).toBe(400);
	});
});

test.describe('transfer session', () => {
	test('mentor requests a transfer', async ({ page, loginAs, db, mail }) => {
		await loginAs('mentor');
		await page.goto(`/dash/sessions/${S.upcoming.id}`);
		await page.getByRole('link', { name: 'Transfer' }).click();
		await pickUser(page, 'Mentor', 'Mary', /Mary Mentor/);
		await page
			.getByRole('button', { name: /Request Transfer|Transfer/ })
			.last()
			.click();
		await expect(page.getByText('Session transfer request sent!')).toBeVisible();
		await expect(page).toHaveURL(new RegExp(`/dash/sessions/${S.upcoming.id}$`));
		const [t] = (await db.query('SELECT * FROM transfers WHERE sessionId=?', [
			S.upcoming.id
		])) as any;
		expect(t[0]).toMatchObject({ oldMentor: U.mentor.id, newMentor: U.mentor2.id });
		const [m] = await mail.wait(1);
		expect(m.to).toEqual(['mentor2@example.com']);
		expect(mailText(m)).toContain(`dash/sessions/${S.upcoming.id}`);
	});

	test('others are refused; invalid input rejected', async ({ page, loginAs, action }) => {
		await loginAs('mentor2');
		await page.goto(`/dash/sessions/${S.upcoming.id}/transfer`);
		await expect(page).toHaveURL(/\/schedule$/);
		expect(
			(await action(`/dash/sessions/${S.upcoming.id}/transfer`, { newMentor: '1' })).type
		).toBe('redirect');
		await loginAs('mentor');
		expect(
			(await action(`/dash/sessions/${S.upcoming.id}/transfer`, { newMentor: 'abc' })).status
		).toBe(400);
	});
});

// Bug: create and edit schemas accept any hour/minute.
test('create and edit reject out-of-range times', async ({ loginAs, db, action }) => {
	test.fail();
	await loginAs('staff');
	const base = {
		date: isoDay(3),
		type: T.twr.id,
		mentor: U.mentor.id,
		student: U.student.id,
		timezone: 'UTC'
	};
	for (const [hour, minute] of [
		[25, 0],
		[13, 75]
	]) {
		expect((await action('/dash/sessions/create', { ...base, hour, minute })).status).toBe(400);
		expect(
			(
				await action(`/dash/sessions/${S.upcoming.id}/edit`, {
					date: isoDay(3),
					hour,
					minute,
					type: T.twr.id,
					mentor: U.mentor.id,
					addException: false
				})
			).status
		).toBe(400);
	}
	expect(await newSessions(db)).toHaveLength(0);
});
