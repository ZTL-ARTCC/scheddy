import {
	test,
	expect,
	U,
	T,
	S,
	availability,
	mailText,
	onlyOn,
	book,
	newSessions
} from './fixtures';
import { DateTime } from 'luxon';

test.beforeEach(({ swapped }) => onlyOn(swapped));

const giveAvailability = (db: any, ...ids: number[]) =>
	Promise.all(
		ids.map((id) =>
			db.query('UPDATE user SET mentorAvailability=? WHERE id=?', [availability(), id])
		)
	);

test('students are sent to their availability; mentors keep the booking page', async ({
	page,
	loginAs
}) => {
	await loginAs('student');
	await page.goto('/schedule');
	await expect(page).toHaveURL(/\/availability$/);
	await expect(page.getByRole('link', { name: 'My Bookings' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Scheduling' })).toHaveCount(0);

	await loginAs('staff');
	await page.goto('/availability');
	for (const name of ['My Bookings', 'Scheduling', 'My Schedule', 'Administration'])
		await expect(page.getByRole('link', { name })).toBeVisible();
	await page.goto('/schedule');
	await expect(page.getByText('Schedule appointment at Test ARTCC')).toBeVisible();
	await expect(page.getByRole('link', { name: 'My Availability' })).toBeVisible();
});

test('log out from the availability page', async ({ page, loginAs }) => {
	await loginAs('student');
	await page.goto('/availability');
	await page.getByRole('button', { name: 'Log out' }).click();
	await expect(page.getByRole('link', { name: 'Login with VATSIM' })).toBeVisible();
});

test('mentor books a student through the UI: type, then student, then time', async ({
	page,
	loginAs,
	db,
	mail
}) => {
	await giveAvailability(db, U.student.id, U.obs.id);
	await loginAs('mentor');
	await page.goto('/schedule');
	await page.getByRole('button', { name: 'Session Type' }).click();
	await expect(page.getByRole('option')).toHaveText([
		'Ground (60 minutes)',
		'Tower (60 minutes)',
		'Approach (90 minutes)'
	]);
	await page.getByRole('option', { name: 'Tower (60 minutes)' }).click();

	await page.getByRole('button', { name: 'Student' }).click();
	await expect(page.getByRole('option')).toHaveText(['Sam Student (S1)']);
	await page.getByRole('option', { name: 'Sam Student (S1)' }).click();
	await page.getByRole('button', { name: 'Date & time' }).click();
	await page.getByRole('option').filter({ hasNotText: 'Sam Student' }).first().click();
	await page.getByRole('button', { name: 'Schedule →' }).click();
	await expect(page.getByText('Session booked 🥳')).toBeVisible();

	const [row] = await newSessions(db);
	expect(row).toMatchObject({
		mentor: U.mentor.id,
		student: U.student.id,
		createdBy: U.mentor.id,
		timezone: 'UTC'
	});
	const mails = await mail.wait(2);
	const st = mailText(mails.find((m) => m.to.includes('student@example.com'))!);
	const mt = mailText(mails.find((m) => m.to.includes('mentor@example.com'))!);
	expect(st).toContain('Mike Mentor has booked a session with you');
	expect(st).toContain(`Cancel: http://localhost:4174/schedule?sessionId=${row.id}`);
	expect(st).not.toContain('Cancel/Reschedule');
	expect(mt).toContain('This is your confirmation for the session you booked');
});

test('changing the type clears the chosen student', async ({ page, loginAs, db }) => {
	await giveAvailability(db, U.student.id);
	await loginAs('mentor');
	await page.goto('/schedule');
	await page.getByRole('button', { name: 'Session Type' }).click();
	await page.getByRole('option', { name: 'Tower (60 minutes)' }).click();
	await page.getByRole('button', { name: 'Student' }).click();
	await page.getByRole('option', { name: 'Sam Student (S1)' }).click();
	await page.getByRole('button', { name: 'Session Type' }).click();
	await page.getByRole('option', { name: 'Approach (90 minutes)' }).click();
	await expect(page.getByRole('button', { name: 'Student' })).toHaveText('Select a student');
	await page.getByRole('button', { name: 'Student' }).click();
	await expect(
		page.getByRole('option', { name: 'No students are available for this session type :(' })
	).toBeVisible();
});

test('other mentors with availability are bookable as students', async ({
	loginAs,
	db,
	pageData
}) => {
	await db.query('UPDATE user SET mentorAvailability=? WHERE id=?', [availability(), U.mentor2.id]);
	await loginAs('mentor');
	const d = await pageData('/schedule');
	expect(d.providerNames[U.mentor2.id]).toBe('Mary Mentor (C1)');
	expect(U.mentor.id in d.providerNames).toBe(false);
});

test('students who cannot be booked are not listed, and the server refuses them', async ({
	loginAs,
	db,
	pageData,
	action
}) => {
	await giveAvailability(db, U.student.id, U.blocked.id);
	await loginAs('mentor');
	let d = await pageData('/schedule');
	expect(U.blocked.id in d.providerNames).toBe(false);
	const slot = d.slotData[T.twr.id].find((s: any) => s.mentor === U.student.id);

	await db.query('UPDATE user SET allowBookings=0 WHERE id=?', [U.student.id]);
	let r = await action('/schedule', book(T.twr.id, slot));
	expect(r.text).toContain('Someone else has already booked this slot');
	await db.query('UPDATE user SET allowBookings=1 WHERE id=?', [U.student.id]);

	await db.query('INSERT INTO session SET ?', {
		id: 'sess-extra',
		mentor: U.mentor2.id,
		student: U.student.id,
		type: T.gnd.id,
		start: DateTime.utc().plus({ days: 9 }).toISO(),
		timezone: 'UTC'
	});
	d = await pageData('/schedule');
	expect(U.student.id in d.providerNames).toBe(false);
	r = await action('/schedule', book(T.twr.id, slot));
	expect(r.type).toBe('failure');
	expect(await newSessions(db)).toHaveLength(0);
});

test('server-side guards on the booking action', async ({ loginAs, db, pageData, action }) => {
	await giveAvailability(db, U.student.id, U.visitor.id);
	await loginAs('mentor');
	const d = await pageData('/schedule');
	const slot = d.slotData[T.twr.id].find((s: any) => s.mentor === U.student.id);

	await loginAs('student');
	expect((await action('/schedule', book(T.twr.id, slot))).status).toBe(403);
	await loginAs('mentor');
	expect((await action(`/schedule?sessionId=${S.upcoming.id}`, book(T.twr.id, slot))).status).toBe(
		403
	);

	await db.query('UPDATE user SET allowedSessionTypes=? WHERE id=?', [
		JSON.stringify([T.gnd.id]),
		U.mentor.id
	]);
	let r = await action('/schedule', book(T.twr.id, slot));
	expect(r.text).toContain('You are not allowed to teach this session type');
	await db.query('UPDATE user SET allowedSessionTypes=? WHERE id=?', [
		JSON.stringify([T.gnd.id, T.twr.id, T.app.id]),
		U.mentor.id
	]);

	await db.query('UPDATE user SET rating=1 WHERE id=?', [U.student.id]);
	r = await action('/schedule', book(T.twr.id, slot));
	expect(r.text).toContain('Someone else has already booked this slot');
	expect(await newSessions(db)).toHaveLength(0);
});

test('a session the student teaches blocks that time; mentors cannot double-book themselves', async ({
	loginAs,
	db,
	pageData,
	action
}) => {
	await giveAvailability(db, U.student.id);
	await loginAs('mentor');
	let slots = (await pageData('/schedule')).slotData[T.twr.id].filter(
		(s: any) => s.mentor === U.student.id
	);
	const [a, b] = [slots[2], slots[4]];
	const start = (s: any) => s.slot.split('/')[0];
	await db.query('INSERT INTO session SET ?', {
		id: 'sess-teach',
		mentor: U.student.id,
		student: U.obs.id,
		type: T.twr.id,
		start: start(a),
		timezone: 'UTC'
	});
	slots = (await pageData('/schedule')).slotData[T.twr.id];
	expect(slots.some((s: any) => s.mentor === U.student.id && s.slot === a.slot)).toBe(false);

	await db.query('INSERT INTO session SET ?', {
		id: 'sess-mine',
		mentor: U.mentor.id,
		student: U.visitor.id,
		type: T.twr.id,
		start: start(b),
		timezone: 'UTC'
	});
	const r = await action('/schedule', book(T.twr.id, b));
	expect(r.text).toContain('You already have a session at this time');
});

test('student session link is cancel-only; window applies', async ({
	page,
	loginAs,
	db,
	action
}) => {
	await loginAs('student');
	await page.goto(`/schedule?sessionId=${S.upcoming.id}`);
	await expect(
		page.getByText('Mentors at Test ARTCC book sessions based on your availability.')
	).toBeVisible();
	await expect(page.getByRole('link', { name: 'Set my availability →' })).toBeVisible();
	await page.getByRole('link', { name: 'Cancel Session' }).click();
	await expect(page.getByText('Are you sure?')).toBeVisible();

	await db.query('UPDATE session SET start=? WHERE id=?', [
		DateTime.utc().plus({ hours: 2 }).toISO(),
		S.upcoming.id
	]);
	await page.goto(`/schedule?sessionId=${S.upcoming.id}`);
	await expect(
		page.getByText('As it is within 24 hours, please contact your mentor to cancel.')
	).toBeVisible();
	expect((await action(`/schedule/cancel/${S.upcoming.id}`)).status).toBe(403);
});

test('My Bookings labels the link "Cancel"', async ({ page, loginAs }) => {
	await loginAs('student');
	await page.goto('/my_sessions');
	await page.getByRole('button', { name: 'Open menu' }).first().click();
	await expect(page.getByRole('menuitem', { name: 'Cancel', exact: true })).toBeVisible();
});

test("a mentor's own pending sessions as a student don't stop them booking others", async ({
	loginAs,
	db,
	pageData,
	action
}) => {
	await giveAvailability(db, U.student.id);
	// past max_days_ahead, so they can't collide with a bookable slot
	for (const days of [20, 21])
		await db.query('INSERT INTO session SET ?', {
			id: `sess-learn-${days}`,
			mentor: U.mentor2.id,
			student: U.mentor.id,
			type: T.gnd.id,
			start: DateTime.utc().plus({ days }).toISO(),
			timezone: 'UTC'
		});
	await loginAs('mentor');
	const slot = (await pageData('/schedule')).slotData[T.twr.id].find(
		(s: any) => s.mentor === U.student.id
	);
	const r = await action('/schedule', book(T.twr.id, slot));
	expect(r.type).toBe('success');
	expect(await newSessions(db)).toHaveLength(1);
});
